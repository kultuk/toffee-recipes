// Write or edit a recipe: a title, tags, a photo, and steps, each with the ingredients it adds
// (the same shape as the table). An ingredient that starts with a number doubles with the page.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Backend, errorText, useOwnRecipe, useRemoveRecipe, useSaveRecipe, useSession, type RecipeInput } from './backend';
import { TagInput } from './TagInput';
import { isTag } from '../../convex/tags';
import { MAX_PHOTO_BYTES } from '../../convex/photo';
import { MAX_TITLE } from '../../convex/validators';
import { SignInGate } from './SignIn';
import { scale } from '../lib/scale';
import { parseAmount } from '../lib/amountText';
import { copyText, myUrl, recipeUrl } from '../lib/api';
import { readRecipe, type ImportedRecipe } from '../lib/importRecipe';
import { tableHtml, enableDrag } from '../lib/table';
import { PROMPT } from '../lib/recipePrompt';
import { BASE_NAME, MAX_VARIANTS, applyVariant, variantsOf, variantsYaml, type Variant } from '../lib/variants';

type Amount = RecipeInput['steps'][number]['do'];
// Each line keeps the stored amount it came from, so editing doesn't lose its extra forms
// (one/half…) unless the text itself changes. `alt` is what each variant (by id) puts in its place:
// a line, or null when the variant removes it; an empty line is "as in the base".
interface Line { text: string; from?: Amount; alt?: Record<number, Line | null> }
interface StepDraft { key: number; do: Line; add: Line[]; extra?: Record<number, Line[]> } // extra: only in a variant
interface VariantDraft { id: number; name: string; title: string }

let nextKey = 1;
const plain = (a: Amount) => scale(a as never, 1).replace(/[⁦-⁩]/g, '');
// Older recipes kept a vegan form on the amount itself; it is a variant now (variantsOf)
const noVegan = (a: Amount): Amount => {
  if (typeof a === 'string' || !('vegan' in a)) return a;
  const { vegan: _, ...rest } = a;
  return rest;
};
const line = (a: Amount): Line => ({ text: plain(noVegan(a)), from: noVegan(a) });
const emptyStep = (): StepDraft => ({ key: nextKey++, do: { text: '' }, add: [{ text: '' }] });

// Stored steps and variants as the form's drafts
function toDrafts(steps: { do: Amount; add: Amount[] }[], variants: Variant[]): { steps: StepDraft[]; variants: VariantDraft[] } {
  const ids = variants.map(() => nextKey++);
  return {
    variants: variants.map((v, n) => ({ id: ids[n], name: v.name, title: v.title ?? '' })),
    steps: steps.map((s, k) => {
      const d: StepDraft = { key: nextKey++, do: line(s.do), add: s.add.length ? s.add.map(line) : [{ text: '' }] };
      variants.forEach((v, n) => {
        const c = v.steps[k] ?? {};
        if (c.do !== undefined) d.do.alt = { ...d.do.alt, [ids[n]]: line(c.do as Amount) };
        for (const x of c.swap ?? []) {
          const l = d.add[x.i];
          if (l) l.alt = { ...l.alt, [ids[n]]: x.to === null ? null : line(x.to as Amount) };
        }
        if (c.extra?.length) d.extra = { ...d.extra, [ids[n]]: c.extra.map((a) => line(a as Amount)) };
      });
      return d;
    }),
  };
}

// "2 כוסות קמח" and "כף שמן" double; "קורט מלח" stays as it is
function toAmount({ text, from }: Line): Amount {
  const t = text.trim().replace(/\s+/g, ' ');
  // Keep a stored amount's extra forms (vegan…); a plain text is read again, as it may now double
  if (from !== undefined && typeof from !== 'string' && plain(from) === t) return from;
  return parseAmount(t) as Amount;
}

// An instruction never doubles by itself ("2 דקות" must stay 2 minutes)
function keepOrText({ text, from }: Line): Amount {
  const t = text.trim().replace(/\s+/g, ' ');
  return from !== undefined && plain(from) === t ? from : t;
}

const filled = (l: Line) => !!l.text.trim();

// The recipe as it will be saved: the steps (empty lines and steps dropped) and each variant along them
function build(steps: StepDraft[], variants: VariantDraft[]) {
  const kept = steps
    .map((s) => ({ ...s, add: s.add.filter(filled) }))
    .filter((s) => filled(s.do) || s.add.length);
  return {
    steps: kept.map((s) => ({ do: keepOrText(s.do), add: s.add.map(toAmount) })),
    variants: variants.map((v) => ({
      name: v.name.trim(),
      ...(v.title.trim() && { title: v.title.trim() }),
      steps: kept.map((s) => {
        const alt = s.do.alt?.[v.id];
        const swap = s.add.flatMap((l, i): { i: number; to: Amount | null }[] => {
          const a = l.alt?.[v.id];
          return a === null ? [{ i, to: null }] : a && filled(a) ? [{ i, to: toAmount(a) }] : [];
        });
        const extra = (s.extra?.[v.id] ?? []).filter(filled).map(toAmount);
        return {
          ...(alt && filled(alt) && { do: keepOrText(alt) }),
          ...(swap.length && { swap }),
          ...(extra.length && { extra }),
        };
      }),
    })),
  };
}

// A photo at most 1600px on its longer side, re-encoded as JPEG, which also drops its metadata (e.g. location);
// lower quality and size until it fits the backend's limit
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  for (const [side, quality] of [[1600, 0.85], [1600, 0.7], [1200, 0.7], [1000, 0.6]] as const) {
    const ratio = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * ratio);
    canvas.height = Math.round(bitmap.height * ratio);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('photo'))), 'image/jpeg', quality));
    if (blob.size <= MAX_PHOTO_BYTES) return blob;
  }
  throw new Error('photo');
}

function CopyPrompt() {
  const [state, setState] = useState<'' | 'done' | 'failed'>('');
  async function copy() {
    setState((await copyText(PROMPT)) ? 'done' : 'failed');
    setTimeout(() => setState(''), 2500);
  }
  return (
    <button type="button" className="ink" onClick={copy}>
      {state === 'done' ? 'הועתק ✓' : state === 'failed' ? 'לא הצלחנו להעתיק' : 'העתקת פרומפט לבינה'}
    </button>
  );
}

// The recipe as YAML in the /format/ shape, for the "למתקדמים" mode. An amount keeps its stored form
// (vegan, fixed amounts…) while its text is unchanged, so switching modes loses nothing.
async function toYaml(title: string, tags: string[], steps: StepDraft[], variants: VariantDraft[], baseName: string): Promise<string> {
  const { Document } = await import('yaml');
  // Key order differs once stored, so compare with sorted keys
  const sorted = (_: string, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);
  const same = (a: unknown, b: unknown) => JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
  // A plain line where reading it again gives the same amount ("2 כוסות קמח"); the full form only for more
  const amount = ({ text, from }: Line): Amount => {
    const t = text.trim().replace(/\s+/g, ' ');
    if (from === undefined || typeof from === 'string' || plain(from) !== t || same(from, parseAmount(t))) return t;
    return from;
  };
  const built = build(steps, variants);
  // A variant's line: plain text where reading it back gives the same amount
  const value = (a: Amount) => (typeof a === 'string' || same(a, parseAmount(plain(a))) ? plain(a) : a);
  const doc = new Document({
    title: title.trim(),
    tags,
    steps: steps
      .map((s) => ({ do: amount(s.do), add: s.add.filter((l) => l.text.trim()).map(amount) }))
      .filter((s) => s.do || s.add.length),
    ...(built.variants.length && baseName.trim() && { base: baseName.trim() }),
    ...(built.variants.length && { variants: variantsYaml(built.variants as never, built.steps as never, value as never) }),
  });
  (doc.get('tags', true) as { flow?: boolean }).flow = true;
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}

// The recipe table as the recipe page will show it, with a quantity picker to check the doubling
function TablePreview({ steps }: { steps: { do: Amount; add: Amount[] }[] }) {
  const [factor, setFactor] = useState(1);
  const tableRef = useRef<HTMLDivElement>(null);
  const html = tableHtml(steps as never);
  useEffect(() => {
    const box = tableRef.current;
    if (!box) return;
    box.querySelectorAll<HTMLElement>('[data-amount]').forEach((el) => { el.textContent = scale(JSON.parse(el.dataset.amount!), factor); });
    const scroller = box.querySelector<HTMLElement>('.scroll');
    if (scroller && !scroller.dataset.drag) { scroller.dataset.drag = '1'; enableDrag(scroller); }
  }, [html, factor]);
  return (
    <>
      <label className="row">
        כמות:
        <span className="select ink">
          <select value={factor} onChange={(e) => setFactor(Number(e.target.value))}>
            {[0.5, 1, 2, 3].map((f) => <option key={f} value={f}>×{f}</option>)}
          </select>
        </span>
        <span className="note">(לבדיקה שהכמויות מוכפלות נכון)</span>
      </label>
      <div className="table-preview" ref={tableRef} dangerouslySetInnerHTML={{ __html: html }} />
    </>
  );
}

// "למתקדמים": the recipe as YAML or JSON in the /format/ shape (e.g. from an AI chat), shown as the table
function Advanced({ text, onText }: { text: string; onText: (t: string) => void }) {
  const [result, setResult] = useState<ImportedRecipe | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!text.trim()) { setResult(null); setError(''); return; }
    let live = true;
    const t = setTimeout(() => {
      readRecipe(text).then(
        (r) => { if (live) { setResult(r); setError(''); } },
        (e: Error) => { if (live) { setResult(null); setError(e.message); } },
      );
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [text]);

  const [shown, setShown] = useState('');
  // Ingredients are read as the form reads them when saving, so the preview doubles the same way
  const read = (a: Amount) => (typeof a === 'string' ? (parseAmount(a) as Amount) : a);
  const variant = result?.variants.find((v) => v.name === shown);
  const steps = result && applyVariant(result.steps as never, variant).map((s) => ({ do: s.do as Amount, add: s.add.map((a) => read(a as Amount)) }));

  return (
    <div className="paste">
      <ol className="note how">
        <li>מעתיקים את הפרומפט: <CopyPrompt /></li>
        <li>מדביקים אותו בצ'אט של הבינה המלאכותית.</li>
        <li>מוסיפים אחריו את המתכון (טקסט, קישור או צילום מסך), ושולחים.</li>
        <li>מדביקים כאן את התשובה, ובודקים בטבלה שהכול נכון.</li>
        <li>שומרים.</li>
      </ol>
      <p className="note">
        <a href={`${import.meta.env.BASE_URL.replace(/\/?$/, '/')}format/`} target="_blank">הסבר מלא</a>
      </p>
      <textarea rows={12} dir="ltr" value={text} onChange={(e) => onText(e.target.value)} placeholder={"להדביק כאן!\u200f"} />
      {error && <p className="error" role="alert">{error}</p>}
      {result && steps && (
        <div className="paste-preview">
          <h3>{variant?.title || result.title}</h3>
          {result.variants.length > 0 && (
            <label className="row">
              גרסה:
              <span className="select ink">
                <select value={shown} onChange={(e) => setShown(e.target.value)}>
                  <option value="">{result.baseName || BASE_NAME}</option>
                  {result.variants.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
                </select>
              </span>
            </label>
          )}
          {result.tags.length > 0 && <p className="note">תגיות: {result.tags.join(', ')}</p>}
          {result.dropped.length > 0 && <p className="note">תגיות שאינן ברשימה של האתר ולא יישמרו: {result.dropped.join(', ')}</p>}
          <TablePreview steps={steps} />
        </div>
      )}
    </div>
  );
}


// A variant's tab: each line of the base recipe, with what the variant puts in its place
function VariantTab({ variant, steps, onVariant, onRemove, setLine, setAlt, setExtra }: {
  variant: VariantDraft;
  steps: StepDraft[];
  onVariant: (v: VariantDraft) => void;
  onRemove: () => void;
  setLine: (k: number, j: number, f: (l: Line) => Line) => void;
  setAlt: (l: Line, id: number, a: Line | null | undefined) => Line;
  setExtra: (k: number, id: number, f: (ls: Line[]) => Line[]) => void;
}) {
  const id = variant.id;
  const row = (k: number, j: number, l: Line, canRemove: boolean) => {
    const alt = l.alt?.[id];
    return (
      <div className={`variant-row${j < 0 ? ' variant-do' : ''}`} key={j}>
        <span className={`base-line${alt === null ? ' gone' : ''}`}>{l.text}</span>
        {alt === null ? (
          <>
            <span className="dropped">מוסר בגרסה הזו</span>
            <button type="button" className="ink small" onClick={() => setLine(k, j, (x) => setAlt(x, id, undefined))}>ביטול</button>
          </>
        ) : (
          <>
            <input value={alt?.text ?? ''} placeholder="כמו בבסיס" aria-label={`במקום: ${l.text}`}
              onChange={(e) => setLine(k, j, (x) => setAlt(x, id, { ...(x.alt?.[id] ?? {}), text: e.target.value, from: x.alt?.[id]?.from }))} />
            {canRemove && <button type="button" className="ink small" onClick={() => setLine(k, j, (x) => setAlt(x, id, null))}>הסרה</button>}
          </>
        )}
      </div>
    );
  };
  return (
    <>
      <div className="variant-head ink">
        <label className="field">
          <span>שם הגרסה (בבחירה בעמוד המתכון)</span>
          <input value={variant.name} onChange={(e) => onVariant({ ...variant, name: e.target.value })} maxLength={30} placeholder="בצל" required />
        </label>
        <label className="field">
          <span>שם המתכון בגרסה הזו (לא חובה)</span>
          <input value={variant.title} onChange={(e) => onVariant({ ...variant, title: e.target.value })} maxLength={MAX_TITLE} placeholder="פשטידת בצל" />
        </label>
        <p className="note">בכל שורה: מימין המתכון הבסיסי, משמאל מה שבא במקומו בגרסה הזו. שדה ריק: כמו בבסיס.</p>
        <button type="button" className="ink danger small" onClick={onRemove}>מחיקת הגרסה</button>
      </div>
      <ol className="steps">
        {steps.map((s, k) => (filled(s.do) || s.add.some(filled)) && (
          <li key={s.key} className="step-card ink">
            <div className="step-head"><strong>שלב {k + 1}</strong></div>
            {filled(s.do) && row(k, -1, s.do, false)}
            {s.add.map((l, j) => filled(l) && row(k, j, l, true))}
            {(s.extra?.[id] ?? []).map((l, j) => (
              <div className="variant-row" key={`x${j}`}>
                <span className="base-line added">רק בגרסה הזו</span>
                <input value={l.text} placeholder="כפית סוכר" onChange={(e) => setExtra(k, id, (ls) => ls.map((y, n) => (n === j ? { ...y, text: e.target.value } : y)))} />
                <button type="button" className="ink small" onClick={() => setExtra(k, id, (ls) => ls.filter((_, n) => n !== j))} >הסרה</button>
              </div>
            ))}
            <button type="button" className="link" onClick={() => setExtra(k, id, (ls) => [...ls, { text: '' }])}>+ מצרך רק בגרסה הזו</button>
          </li>
        ))}
      </ol>
    </>
  );
}

function Form({ slug }: { slug: string | null }) {
  const existing = useOwnRecipe(slug);
  const saveRecipe = useSaveRecipe();
  const removeRecipe = useRemoveRecipe();
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [steps, setSteps] = useState<StepDraft[]>([emptyStep()]);
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [baseName, setBaseName] = useState('');
  const [tab, setTab] = useState(0); // 0: the base recipe; otherwise a variant's id
  const [photo, setPhoto] = useState<Blob | null | undefined>(undefined);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(!slug);
  // 'yaml' is "למתקדמים": the whole recipe as text, in place of the fields; each switch carries the recipe over
  const [mode, setMode] = useState<'form' | 'yaml'>('form');
  const [yamlText, setYamlText] = useState('');

  useEffect(() => {
    if (!existing || loaded) return;
    setTitle(existing.title);
    setTags(existing.tags.filter(isTag)); // tags from before the tag list are dropped
    const d = toDrafts(existing.steps, variantsOf(existing.steps as never, existing.variants as never) as Variant[]);
    setSteps(d.steps);
    setVariants(d.variants);
    setBaseName(existing.baseName ?? '');
    setPreview(existing.imageUrl);
    setLoaded(true);
  }, [existing, loaded]);

  if (slug && existing === undefined) return <p className="message">טוען…</p>;
  if (slug && existing === null) return <p className="message">המתכון לא נמצא, או שהוא לא שלך.</p>;

  const change = (i: number, f: (s: StepDraft) => StepDraft) => setSteps((all) => all.map((s, j) => (j === i ? f(s) : s)));
  const move = (i: number, d: number) =>
    setSteps((all) => {
      const next = [...all];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });

  async function toYamlMode() {
    if (mode === 'yaml') return;
    const filled = title.trim() || tags.length || steps.some((st) => st.do.text.trim() || st.add.some((l) => l.text.trim()));
    setYamlText(filled ? await toYaml(title, tags, steps, variants, baseName) : '');
    setError('');
    setMode('yaml');
  }

  async function toFormMode() {
    if (mode === 'form') return;
    if (yamlText.trim()) {
      try {
        const r = await readRecipe(yamlText);
        setTitle(r.title);
        setTags(r.tags);
        const d = toDrafts(r.steps, r.variants);
        setSteps(d.steps);
        setVariants(d.variants);
        setBaseName(r.baseName);
        setTab(0);
      } catch (err) {
        if (!confirm(`${(err as Error).message}\n\nלחזור לטופס בלי מה שכתוב כאן?`)) return;
      }
    }
    setError('');
    setMode('form');
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    try {
      const blob = await shrink(file);
      setPhoto(blob);
      setPreview(URL.createObjectURL(blob));
    } catch {
      setError('לא הצלחנו לקרוא את התמונה');
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    let recipe = { title, tags, steps, variants, baseName };
    if (mode === 'yaml') {
      try {
        const r = await readRecipe(yamlText);
        recipe = { title: r.title, tags: r.tags, ...toDrafts(r.steps, r.variants), baseName: r.baseName };
      } catch (err) {
        return setError((err as Error).message);
      }
    }
    const built = build(recipe.steps, recipe.variants);
    if (built.steps.some((s) => !plain(s.do as Amount).trim())) return setError('לכל שלב צריך הוראה (מה עושים)');
    if (!built.steps.length) return setError('צריך לפחות שלב אחד');
    if (built.variants.some((v) => !v.name)) return setError('לכל גרסה צריך שם');
    if (new Set(built.variants.map((v) => v.name)).size < built.variants.length) return setError('יש שתי גרסאות באותו שם');
    setBusy(true);
    try {
      const saved = await saveRecipe({
        slug: slug ?? undefined,
        title: recipe.title,
        tags: recipe.tags,
        steps: built.steps,
        variants: built.variants as never,
        baseName: recipe.baseName.trim() || undefined,
        photo,
      });
      location.href = recipeUrl(saved);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  async function remove() {
    if (!slug || !confirm('למחוק את המתכון? אי אפשר לבטל את זה.')) return;
    setBusy(true);
    try {
      await removeRecipe(slug);
      location.href = myUrl();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  // The recipe as it will be saved, for the table preview of the tab shown (an instruction still empty shows as blank)
  const built = build(steps, variants);
  const active = variants.find((v) => v.id === tab);
  const activeIndex = variants.findIndex((v) => v.id === tab);
  const formSteps = applyVariant(built.steps as never, built.variants[activeIndex] as never) as { do: Amount; add: Amount[] }[];
  const setLine = (k: number, j: number, f: (l: Line) => Line) =>
    change(k, (x) => (j < 0 ? { ...x, do: f(x.do) } : { ...x, add: x.add.map((y, n) => (n === j ? f(y) : y)) }));
  const setAlt = (l: Line, id: number, a: Line | null | undefined): Line => {
    const alt = { ...l.alt };
    if (a === undefined) delete alt[id]; else alt[id] = a;
    return { ...l, alt };
  };
  const setExtra = (k: number, id: number, f: (ls: Line[]) => Line[]) =>
    change(k, (x) => ({ ...x, extra: { ...x.extra, [id]: f(x.extra?.[id] ?? []) } }));
  function addVariant() {
    const id = nextKey++;
    setVariants((all) => [...all, { id, name: '', title: '' }]);
    setTab(id);
  }
  function removeVariant(id: number) {
    if (!confirm('למחוק את הגרסה?')) return;
    setVariants((all) => all.filter((v) => v.id !== id));
    setTab(0);
  }

  const photoField = (
    <div className="field">
      <span>תמונה (לא חובה)</span>
      {preview && <img className="preview ink" src={preview} alt="" />}
      <div className="row">
        <label className="button ink">
          {preview ? 'החלפת תמונה' : 'בחירת תמונה'}
          <input type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} />
        </label>
        {preview && (
          <button type="button" className="ink" onClick={() => { setPhoto(null); setPreview(null); }}>הסרת התמונה</button>
        )}
      </div>
    </div>
  );

  return (
    <form className="editor" onSubmit={submit}>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" className="ink" aria-selected={mode === 'form'} onClick={toFormMode}>טופס</button>
        <button type="button" role="tab" className="ink" aria-selected={mode === 'yaml'} onClick={toYamlMode}>למתקדמים: הדבקה</button>
      </div>
      {mode === 'yaml' ? (
        <>
          <Advanced text={yamlText} onText={setYamlText} />
          {photoField}
        </>
      ) : (
        <>
          <label className="field">
            <span>שם המתכון</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={MAX_TITLE} />
          </label>
          <div className="field">
            <span>תגיות</span>
            <TagInput value={tags} onChange={setTags} />
          </div>

          {photoField}

          <h2>שלבים</h2>
          <div className="tabs variant-tabs" role="tablist" aria-label="גרסאות">
            <button type="button" role="tab" className="ink" aria-selected={tab === 0} onClick={() => setTab(0)}>
              {variants.length ? `בסיס: ${baseName.trim() || BASE_NAME}` : 'המתכון'}
            </button>
            {variants.map((v) => (
              <button type="button" role="tab" key={v.id} className="ink" aria-selected={tab === v.id} onClick={() => setTab(v.id)}>
                {v.name.trim() || 'גרסה חדשה'}
              </button>
            ))}
            {variants.length < MAX_VARIANTS && <button type="button" className="ink add-variant" onClick={addVariant}>+ גרסה</button>}
          </div>
          {active ? (
            <VariantTab
              variant={active}
              steps={steps}
              onVariant={(v) => setVariants((all) => all.map((x) => (x.id === v.id ? v : x)))}
              onRemove={() => removeVariant(active.id)}
              setLine={setLine}
              setAlt={setAlt}
              setExtra={setExtra}
            />
          ) : (<>
          {variants.length > 0 && (
            <label className="field">
              <span>שם המתכון הבסיסי בבחירת הגרסה (לא חובה)</span>
              <input value={baseName} onChange={(e) => setBaseName(e.target.value)} maxLength={30} placeholder={BASE_NAME} />
            </label>
          )}
          <p className="note">בכל שלב: מה עושים, ואילו מצרכים מוסיפים בו. כמות בתחילת השורה ("2 כוסות קמח") תוכפל כשמכפילים את המתכון.</p>
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={s.key} className="step-card ink">
                <div className="step-head">
                  <strong>שלב {i + 1}</strong>
                  <span className="row">
                    <button type="button" className="ink small" disabled={i === 0} onClick={() => move(i, -1)} aria-label="הזזה למעלה">↑</button>
                    <button type="button" className="ink small" disabled={i === steps.length - 1} onClick={() => move(i, 1)} aria-label="הזזה למטה">↓</button>
                    <button type="button" className="ink small" disabled={steps.length === 1} onClick={() => setSteps((all) => all.filter((_, j) => j !== i))} aria-label="מחיקת השלב">✕</button>
                  </span>
                </div>
                <label className="field">
                  <span>מה עושים</span>
                  <textarea rows={2} value={s.do.text} onChange={(e) => change(i, (x) => ({ ...x, do: { ...x.do, text: e.target.value } }))} placeholder="לערבב בקערה" />
                </label>
                <div className="field">
                  <span>מצרכים שמוסיפים בשלב הזה</span>
                  {s.add.map((l, j) => (
                    <div className="row" key={j}>
                      <input value={l.text} placeholder="2 כוסות קמח" onChange={(e) => change(i, (x) => ({ ...x, add: x.add.map((y, k) => (k === j ? { ...y, text: e.target.value } : y)) }))} />
                      <button type="button" className="ink small" onClick={() => change(i, (x) => ({ ...x, add: x.add.filter((_, k) => k !== j) }))} aria-label="מחיקת המצרך">✕</button>
                    </div>
                  ))}
                  <button type="button" className="link" onClick={() => change(i, (x) => ({ ...x, add: [...x.add, { text: '' }] }))}>+ מצרך</button>
                </div>
              </li>
            ))}
          </ol>
          <button type="button" className="ink" onClick={() => setSteps((all) => [...all, emptyStep()])}>+ שלב</button>
          </>)}
          {formSteps.length > 0 && (
            <div className="paste-preview">
              <h2>תצוגה מקדימה{active ? `: ${active.title.trim() || active.name.trim() || 'גרסה חדשה'}` : ''}</h2>
              <TablePreview steps={formSteps} />
            </div>
          )}
        </>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      <div className="row actions">
        <button type="submit" className="ink primary" disabled={busy}>{busy ? 'שומר…' : 'שמירה'}</button>
        {slug && <button type="button" className="ink danger" disabled={busy} onClick={remove}>מחיקת המתכון</button>}
      </div>
      <p className="note">
        {localStorage.getItem('toffee.admin')
          ? 'המתכונים שלך עולים לעמוד הראשי עם השמירה.'
          : 'אחרי השמירה המתכון זמין לכל מי שיש לו את הקישור. הוא לא מופיע בעמוד הראשי.'}
      </p>
    </form>
  );
}

function Page() {
  const slug = new URLSearchParams(location.search).get('id');
  const { me } = useSession();
  return (
    <SignInGate>
      <h1>{slug ? 'עריכת מתכון' : 'מתכון חדש'}</h1>
      {me && <Form slug={slug} />}
    </SignInGate>
  );
}

export default function Editor() {
  return <Backend><Page /></Backend>;
}
