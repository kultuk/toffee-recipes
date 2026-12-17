// Write or edit a recipe: a title, tags, a photo, and steps, each with the ingredients it adds
// (the same shape as the table). An ingredient that starts with a number doubles with the page.
import { useEffect, useState, type FormEvent } from 'react';
import { Backend, errorText, useOwnRecipe, useRemoveRecipe, useSaveRecipe, useSession, type RecipeInput } from './backend';
import { TagInput } from './TagInput';
import { isTag } from '../../convex/tags';
import { MAX_PHOTO_BYTES } from '../../convex/photo';
import { SignInGate } from './SignIn';
import { scale } from '../lib/scale';
import { parseAmount } from '../lib/amountText';
import { myUrl, recipeUrl } from '../lib/api';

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
    const clean = steps
      .map((s) => ({ do: s.do, add: s.add.filter((l) => l.text.trim()) }))
      .filter((s) => s.do.text.trim() || s.add.length);
    if (clean.some((s) => !s.do.text.trim())) return setError('לכל שלב צריך הוראה (מה עושים)');
    if (!clean.length) return setError('צריך לפחות שלב אחד');
    setBusy(true);
    try {
      const saved = await saveRecipe({
        slug: slug ?? undefined,
        title,
        tags,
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

  return (
    <form className="editor" onSubmit={submit}>
      <label className="field">
        <span>שם המתכון</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80} />
      </label>
      <div className="field">
        <span>תגיות</span>
        <TagInput value={tags} onChange={setTags} />
      </div>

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
