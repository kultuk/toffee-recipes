// Reads a recipe pasted in the editor's "למתקדמים" box: YAML or JSON (JSON is YAML too) in the shape
// described on /format/. Ingredients are plain lines, read like the editor's lines (a number at the start
// doubles); the full amount objects of the recipe YAML files are taken too. The backend still checks it all.
import { MAX_TITLE, type Amount } from '../../convex/validators';
import { isTag } from '../../convex/tags';
import { readVariants, variantsOf, type Variant } from './variants';

export interface ImportedRecipe {
  title: string;
  tags: string[];
  dropped: string[]; // tags not on the site's list
  steps: { do: Amount; add: Amount[] }[];
  variants: Variant[]; // plain lines in them are left as text too
  baseName: string;
}

const KEYS = ['qty', 'many', 'one', 'half', 'quarter', 'at'] as const;

// Only the known fields, so the backend's validator doesn't refuse an extra one
function amountObject(o: Record<string, unknown>, where: string): Exclude<Amount, string> {
  const qty = o.qty;
  const nums = [qty].flat();
  if (!nums.length || nums.length > 2 || nums.some((n) => typeof n !== 'number' || !(n > 0)) || typeof o.many !== 'string')
    throw new Error(`${where}: כמות לא תקינה. עדיף לכתוב שורה רגילה, כמו "2 כוסות קמח"`);
  const out: Record<string, unknown> = {};
  for (const k of KEYS) if (o[k] !== undefined) out[k] = k === 'at' ? Object.fromEntries(Object.entries(o.at as object).map(([f, t]) => [f, String(t)])) : o[k];
  if (o.vegan && typeof o.vegan === 'object') {
    const { vegan: _, ...plain } = amountObject(o.vegan as Record<string, unknown>, where);
    out.vegan = plain;
  }
  return out as Exclude<Amount, string>;
}

function amount(v: unknown, where: string): Amount {
  if (typeof v === 'string') return v.trim().replace(/\s+/g, ' ');
  if (typeof v === 'number') return String(v);
  if (v && typeof v === 'object' && !Array.isArray(v)) return amountObject(v as Record<string, unknown>, where);
  throw new Error(`${where}: צריך להיות שורת טקסט`);
}

const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
const inlineList = (s: string) => unquote(s).replace(/^\[(.*)\]$/, '$1').split(',').map(unquote).filter(Boolean);

// When the YAML doesn't parse: a chat that shows the answer as a list instead of a code block loses the
// indentation on copy. The keys are known, so read it line by line, ignoring indentation.
function readLines(source: string): Record<string, unknown> | null {
  const r: { title?: string; tags: string[]; steps: { do: string; add: string[] }[] } = { tags: [], steps: [] };
  let mode: 'tags' | 'steps' | 'add' | '' = '';
  for (const raw of source.split('\n')) {
    const l = raw.trim().replace(/^[-*•]\s*(?=(do|add)\s*:)/, '- ');
    if (!l || l.startsWith('#') || l.startsWith('```')) continue;
    const m = l.match(/^(-\s+)?(title|tags|steps|do|add)\s*:\s*(.*)$/);
    const step = r.steps[r.steps.length - 1];
    if (!m && !mode && r.title === undefined) continue; // the chat's own words before the recipe
    if (m) {
      const [, , key, value] = m;
      if (key === 'title') r.title = unquote(value);
      else if (key === 'tags') { mode = 'tags'; r.tags.push(...inlineList(value)); }
      else if (key === 'steps') mode = 'steps';
      else if (key === 'do') { r.steps.push({ do: unquote(value), add: [] }); mode = 'steps'; }
      else if (key === 'add') {
        if (!step) return null;
        mode = 'add';
        if (value.trim()) step.add.push(...inlineList(value));
      }
    } else if (/^[-*•]\s+/.test(l)) {
      const item = unquote(l.replace(/^[-*•]\s+/, ''));
      if (mode === 'tags') r.tags.push(item);
      else if (mode === 'add' && step) step.add.push(item);
      else if (mode === 'steps') r.steps.push({ do: item, add: [] });
      else return null;
    } else if (mode === 'add' && step) step.add.push(unquote(l)); // a list copied without its dashes
    else if (mode === 'tags') r.tags.push(...inlineList(l));
    else return null;
  }
  return r.title || r.steps.length ? r : null;
}

export async function readRecipe(text: string): Promise<ImportedRecipe> {
  // An AI answer often wraps it in a ```yaml block, with a line of text before it. Copying from a chat can bring
  // non-breaking spaces, tabs and invisible direction marks, which YAML reads wrongly.
  const fenced = text.match(/```[a-zA-Z]*\s*\n([\s\S]*?)```/);
  const source = (fenced ? fenced[1] : text)
    .replace(/[‎‏‪-‮⁦-⁩﻿​]/g, '')
    .replace(/[   ]/g, ' ')
    .replace(/\t/g, '  ')
    .replace(/\r/g, '')
    .trim();
  if (!source) throw new Error('אין מה לקרוא');
  const { parse } = await import('yaml');
  let data: unknown;
  try {
    data = parse(source);
  } catch (e) {
    data = readLines(source);
    if (!data) {
      const line = (e as { linePos?: { line: number }[] }).linePos?.[0]?.line;
      throw new Error(`המבנה לא תקין${line ? ` (בשורה ${line})` : ''}. כדאי לבדוק את ההזחות ואת הנקודתיים`);
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('חסרים השדות title ו-steps');
  const r = data as Record<string, unknown>;
  const title = typeof r.title === 'string' || typeof r.title === 'number' ? String(r.title).trim() : '';
  if (!title) throw new Error('חסר שם המתכון (title)');
  if (title.length > MAX_TITLE) throw new Error(`שם המתכון ארוך מדי: ${title.length} תווים, ואפשר עד ${MAX_TITLE}`);

  const rawTags = r.tags == null ? [] : Array.isArray(r.tags) ? r.tags : String(r.tags).split(',');
  const allTags = [...new Set(rawTags.map((t) => String(t).trim()).filter(Boolean))];
  const tags = allTags.filter(isTag);
  const dropped = allTags.filter((t) => !isTag(t));

  if (!Array.isArray(r.steps) || !r.steps.length) throw new Error('חסרים שלבים (steps), כרשימה');
  const steps = r.steps.map((s, i) => {
    const where = `שלב ${i + 1}`;
    if (typeof s === 'string') return { do: amount(s, where), add: [] };
    if (!s || typeof s !== 'object') throw new Error(`${where}: צריך do ו-add`);
    const step = s as Record<string, unknown>;
    const todo = amount(step.do, where);
    if (!todo || (typeof todo === 'string' && !todo.trim())) throw new Error(`${where}: חסרה הוראה (do)`);
    const add = step.add == null ? [] : Array.isArray(step.add) ? step.add : [step.add];
    return { do: todo, add: add.map((a, j) => amount(a, `${where}, מצרך ${j + 1}`)).filter((a) => a !== '') };
  });
  // An amount's old "vegan" form (the owner's files used to have it) becomes a variant too
  const variants = (r.variants != null ? readVariants(r.variants, steps as never, amount as never) : variantsOf(steps as never, [])) as Variant[];
  const baseName = typeof r.base === 'string' || typeof r.base === 'number' ? String(r.base).trim() : '';
  return { title, tags, dropped, steps, variants, baseName };
}
