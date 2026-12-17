// Write or edit a recipe: a title, tags, a photo, and steps, each with the ingredients it adds
// (the same shape as the table). An ingredient that starts with a number doubles with the page.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Backend, errorText, useOwnRecipe, useRemoveRecipe, useSaveRecipe, useSession, type RecipeInput } from './backend';
import { TagInput } from './TagInput';
import { isTag } from '../../convex/tags';
import { MAX_PHOTO_BYTES } from '../../convex/photo';
import { SignInGate } from './SignIn';
import { scale } from '../lib/scale';
import { parseAmount } from '../lib/amountText';
import { myUrl, recipeUrl } from '../lib/api';
import { readRecipe, type ImportedRecipe } from '../lib/importRecipe';
import { tableHtml, enableDrag } from '../lib/table';
import { PROMPT } from '../lib/recipePrompt';

type Amount = RecipeInput['steps'][number]['do'];
// Each line keeps the stored amount it came from, so editing doesn't lose its extra forms
// (one/half/vegan…) unless the text itself changes
interface Line { text: string; from?: Amount }
interface StepDraft { key: number; do: Line; add: Line[] }

let nextKey = 1;
const plain = (a: Amount) => scale(a as never, 1).replace(/[⁦-⁩]/g, '');
const line = (a: Amount): Line => ({ text: plain(a), from: a });
const emptyStep = (): StepDraft => ({ key: nextKey++, do: { text: '' }, add: [{ text: '' }] });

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

// The prompt for an AI chat (as on /format/); without clipboard permission, the older copy command
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    area.style.cssText = 'position:fixed;opacity:0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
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
async function toYaml(title: string, tags: string[], steps: StepDraft[]): Promise<string> {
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
  const doc = new Document({
    title: title.trim(),
    tags,
    steps: steps
      .map((s) => ({ do: amount(s.do), add: s.add.filter((l) => l.text.trim()).map(amount) }))
      .filter((s) => s.do || s.add.length),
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
        <select value={factor} onChange={(e) => setFactor(Number(e.target.value))}>
          {[0.5, 1, 2, 3].map((f) => <option key={f} value={f}>×{f}</option>)}
        </select>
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

  // Ingredients are read as the form reads them when saving, so the preview doubles the same way
  const steps = result?.steps.map((s) => ({ do: s.do, add: s.add.map((a) => (typeof a === 'string' ? (parseAmount(a) as Amount) : a)) }));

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
      <textarea rows={12} dir="ltr" value={text} onChange={(e) => onText(e.target.value)} placeholder={'title: ...\ntags: [...]\nsteps:\n  - do: ...\n    add:\n      - ...'} />
      {error && <p className="error" role="alert">{error}</p>}
      {result && steps && (
        <div className="paste-preview">
          <h3>{result.title}</h3>
          {result.tags.length > 0 && <p className="note">תגיות: {result.tags.join(', ')}</p>}
          {result.dropped.length > 0 && <p className="note">תגיות שאינן ברשימה של האתר ולא יישמרו: {result.dropped.join(', ')}</p>}
          <TablePreview steps={steps} />
        </div>
      )}
    </div>
  );
}

const draftsOf = (r: ImportedRecipe): StepDraft[] =>
  r.steps.map((s) => ({ key: nextKey++, do: line(s.do), add: s.add.length ? s.add.map(line) : [{ text: '' }] }));

function Form({ slug }: { slug: string | null }) {
  const existing = useOwnRecipe(slug);
  const saveRecipe = useSaveRecipe();
  const removeRecipe = useRemoveRecipe();
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [steps, setSteps] = useState<StepDraft[]>([emptyStep()]);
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
    setSteps(existing.steps.map((s) => ({ key: nextKey++, do: line(s.do), add: s.add.map(line) })));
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
    setYamlText(filled ? await toYaml(title, tags, steps) : '');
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
        setSteps(draftsOf(r));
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
    let recipe = { title, tags, steps };
    if (mode === 'yaml') {
      try {
        const r = await readRecipe(yamlText);
        recipe = { title: r.title, tags: r.tags, steps: draftsOf(r) };
      } catch (err) {
        return setError((err as Error).message);
      }
    }
    const clean = recipe.steps
      .map((s) => ({ do: s.do, add: s.add.filter((l) => l.text.trim()) }))
      .filter((s) => s.do.text.trim() || s.add.length);
    if (clean.some((s) => !s.do.text.trim())) return setError('לכל שלב צריך הוראה (מה עושים)');
    if (!clean.length) return setError('צריך לפחות שלב אחד');
    setBusy(true);
    try {
      const saved = await saveRecipe({
        slug: slug ?? undefined,
        title: recipe.title,
        tags: recipe.tags,
        steps: clean.map((s) => ({ do: keepOrText(s.do), add: s.add.map(toAmount) })),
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

  // The steps as they will be saved, for the table preview (an instruction that is still empty shows as blank)
  const formSteps = steps
    .map((st) => ({ do: keepOrText(st.do), add: st.add.filter((l) => l.text.trim()).map(toAmount) }))
    .filter((st) => st.do || st.add.length);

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
            <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80} />
          </label>
          <div className="field">
            <span>תגיות</span>
            <TagInput value={tags} onChange={setTags} />
          </div>

          {photoField}

          <h2>שלבים</h2>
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
          {formSteps.length > 0 && (
            <div className="paste-preview">
              <h2>תצוגה מקדימה</h2>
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
      <p className="note">אחרי השמירה המתכון זמין לכל מי שיש לו את הקישור. הוא לא מופיע בעמוד הראשי.</p>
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
