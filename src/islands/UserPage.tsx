// A user's page (/u/): their recipes for everyone; for the user themself also their state, editing,
// settings, favourites and account (this used to be a separate המתכונים שלי page)
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Backend, errorText, useDeleteAccount, useFavoriteCounts, useFavorites, useFavoritesOf, useMyRecipes, useProfile, useRequestSpace, useSaveSettings, useSession, useSetFavorite, useSuggest, useCookHeart, useMyCooks, useCooksOf, type Me } from './backend';
import { SignInGate } from './SignIn';
import { PushAsk, PushSwitch } from './Push';
import { ViewSwitch } from './ViewSwitch';
import { STATUS_TEXT, absolute, dateText, editUrl, privacyUrl, profileUrl, recipeUrl, shareLink, signInUrl, type RecipeCard } from '../lib/api';
import { PLACEHOLDER_COLORS } from '../lib/cards';
import { HEART_PATH, favCountLabel } from '../lib/favCount';

const SHARE_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></svg>
);
const PENCIL_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3l4 4L8 20H4v-4L17 3z" /><path d="M14 6l4 4" /></svg>
);
const PLUS_ICON = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const GLOBE_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18M4.5 7.5h15M4.5 16.5h15" /></svg>
);
const UNDO_ICON = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>;

// A button that shares or copies a link and says so for a moment. With `icon`, it shows only the
// icon (the label is its name for screen readers and its tooltip) until it has something to say.
function ShareButton({ url, title, label, icon }: { url: string; title: string; label: string; icon?: boolean }) {
  const [done, setDone] = useState('');
  async function click() {
    const result = await shareLink(absolute(url), title);
    setDone(result === 'copied' ? 'הקישור הועתק' : result === 'failed' ? 'לא הצלחנו להעתיק' : '');
    setTimeout(() => setDone(''), 2000);
  }
  if (icon) {
    return (
      <button type="button" className="ink icon" onClick={click} aria-label={label} title={label}>
        {done ? <span aria-live="polite">{done}</span> : SHARE_ICON}
      </button>
    );
  }
  return <button type="button" className="ink" onClick={click} aria-live="polite">{done || label}</button>;
}

// "עריכת פרטים": a floating form with the user's settings (name, whether others see their favourites,
// and any later ones). Changes are kept only on "שמירה".
function Settings({ me }: { me: Me }) {
  const save = useSaveSettings();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(me.name);
  const [favoritesPublic, setFavoritesPublic] = useState(me.favoritesPublic);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function open() {
    setName(me.name);
    setFavoritesPublic(me.favoritesPublic);
    setError('');
    dialog.current?.showModal();
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await save({ name, favoritesPublic });
      dialog.current?.close();
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }
  return (
    <>
      <button type="button" className="ink icon" onClick={open} aria-label="עריכת פרטים" title="עריכת פרטים">{PENCIL_ICON}</button>
      <dialog ref={dialog} className="settings-dialog ink" aria-labelledby="settings-title">
        <form onSubmit={submit}>
          <h2 id="settings-title">עריכת פרטים</h2>
          <p className="note">העמוד שלך מציג את המתכונים שלך לכל מי שיש לו את הקישור אליו. מצב המתכונים והעריכה מוצגים רק לך.</p>
          <label className="field">
            <span>השם שמופיע על המתכונים שלך</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
          </label>
          <label className="switch">
            <input type="checkbox" role="switch" checked={favoritesPublic} onChange={(e) => setFavoritesPublic(e.target.checked)} />
            <span className="track" aria-hidden="true" />
            <span>להציג את המתכונים המועדפים שלי בעמוד שלי, לכל מי שיש לו את הקישור</span>
          </label>
          <PushSwitch label="התראות במכשיר הזה, למשל כשמתכון שלך מאושר לעמוד הראשי" />
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row">
            <button type="submit" className="ink primary" disabled={busy}>שמירה</button>
            <button type="button" className="ink" onClick={() => dialog.current?.close()}>ביטול</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

// The heart with how many people favourite a recipe; nothing when nobody does
function FavCount({ n }: { n: number | undefined }) {
  if (!n) return null;
  return (
    <span className="fav-count" role="img" aria-label={favCountLabel(n)} title={favCountLabel(n)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={HEART_PATH} /></svg>
      {n}
    </span>
  );
}

type Counts = Record<string, number> | undefined;

const heartsLabel = (n: number) => (n === 1 ? 'אדם אחד אהב/ה את העמוד' : `${n} אנשים אהבו את העמוד`);

// The heart on someone else's page: adds them to "בשלנים שאהבתי", with how many have a heart on them.
// Signed out, it goes to sign-in and back here.
function CookHeart({ profileId, hearts, signedIn }: { profileId: string; hearts: number; signedIn: boolean }) {
  const { on, set } = useCookHeart(profileId, signedIn);
  const [busy, setBusy] = useState(false);
  async function click() {
    if (!signedIn) { location.href = signInUrl(); return; }
    setBusy(true);
    try { await set(!on); } catch (err) { alert(errorText(err)); }
    setBusy(false);
  }
  const label = on ? 'הסרה מהבשלנים שאהבתי' : 'הוספה לבשלנים שאהבתי';
  return (
    <div className="cook-heart">
      <button type="button" className="ink icon heart" aria-pressed={!!on} disabled={busy || (signedIn && on === undefined)} onClick={click} aria-label={label} title={label}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={HEART_PATH} /></svg>
      </button>
      {hearts > 0 && <span className="note">{heartsLabel(hearts)}</span>}
    </div>
  );
}

type CookRows = NonNullable<ReturnType<typeof useMyCooks>>;

// "בשלנים שאהבתי": names that link to their pages; nothing when there are none
function CookList({ cooks }: { cooks: CookRows | undefined }) {
  if (!cooks?.length) return null;
  return (
    <section className="favorites">
      <h2 className="page-title">בשלנים שאהבתי</h2>
      <ul className="cook-list">
        {cooks.map((c) => (
          <li key={c.profileId}>
            <a className="ink" href={profileUrl(c.profileId)}>
              <strong>{c.name}</strong>
              <span className="note">{c.recipeCount === 1 ? 'מתכון אחד' : `${c.recipeCount} מתכונים`}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MyCooks() {
  return <CookList cooks={useMyCooks()} />;
}

function TheirCooks({ profileId }: { profileId: string }) {
  return <CookList cooks={useCooksOf(profileId)} />;
}

// Ask for the main page, or take the request back
function SuggestButton({ r }: { r: RecipeCard }) {
  const suggest = useSuggest();
  const [busy, setBusy] = useState(false);
  if (r.status !== 'link' && r.status !== 'waiting') return null;
  const on = r.status === 'link';
  const admin = !!localStorage.getItem('toffee.admin');
  async function click() {
    if (on && !confirm(admin
      ? 'האם ברצונך להעלות מתכון זה לדף הראשי? הוא יהיה זמין לכל המשתמשים'
      : 'האם ברצונך להציע מתכון זה לדף הראשי? אחרי אישור מנהלי האתר הוא יהיה זמין לכל המשתמשים')) return;
    setBusy(true);
    try { await suggest(r.slug, on); } catch (err) { alert(errorText(err)); }
    setBusy(false);
  }
  const label = !on ? 'ביטול ההצעה' : admin ? 'העלאה לעמוד הראשי' : 'הצעה לעמוד הראשי';
  return (
    <button type="button" className="ink icon" disabled={busy} onClick={click} aria-label={label} title={label}>
      {on ? GLOBE_ICON : UNDO_ICON}
    </button>
  );
}

function Card({ r, i, count }: { r: RecipeCard; i: number; count: number | undefined }) {
  return (
    <li className="ink">
      <a className="card-link" href={recipeUrl(r.slug)}>
        <FavCount n={count} />
        {r.imageUrl ? (
          <img className="photo" src={r.imageUrl} alt="" loading="lazy" />
        ) : (
          <div className="photo" style={{ background: PLACEHOLDER_COLORS[i % 3] }} aria-hidden="true">{r.title[0]}</div>
        )}
        <div className="text">
          <h2>{r.title}</h2>
          <p>{r.ingredientCount} מצרכים · {r.stepCount} שלבים · עודכן ב-{dateText(r.updatedAt)}</p>
          {r.status !== 'link' && <span className={`status ${r.status}`}>{STATUS_TEXT[r.status]}</span>}
          {r.changed && <p className="status-note">השינויים האחרונים ממתינים לאישור. בינתיים בעמוד הראשי מופיעה הגרסה הקודמת.</p>}
          {r.note !== null && !r.changed && (
            <p className="status-note">
              {r.status === 'public' ? 'השינויים האחרונים לא אושרו, ובעמוד הראשי נשארה הגרסה הקודמת' : 'לא אושר לעמוד הראשי'}
              {r.note && `: ${r.note}`}
            </p>
          )}
        </div>
      </a>
      <div className="card-actions">
        <a className="ink icon" href={editUrl(r.slug)} aria-label="עריכה" title="עריכה">{PENCIL_ICON}</a>
        <ShareButton url={recipeUrl(r.slug)} title={r.title} label="שיתוף קישור" icon />
        <SuggestButton r={r} />
      </div>
    </li>
  );
}

// How many recipes the user has room for; when it's full, a request to the owner for more
function Space({ count, quota, requested }: { count: number; quota: number; requested: boolean }) {
  const request = useRequestSpace();
  const [busy, setBusy] = useState(false);
  const full = count >= quota;
  async function click() {
    setBusy(true);
    try { await request(); } catch (err) { alert(errorText(err)); }
    setBusy(false);
  }
  return (
    <div className="space">
      <p>{count === 1 ? 'מתכון אחד' : `${count} מתכונים`}</p>
      {full && (requested ? (
        <p className="status-note">אין מקום למתכונים נוספים. הבקשה למקום נוסף נשלחה למנהלי האתר.</p>
      ) : (
        <>
          <p>אין מקום למתכונים נוספים.</p>
          <button type="button" className="ink" disabled={busy} onClick={click}>בקשת מקום למתכונים נוספים</button>
        </>
      ))}
    </div>
  );
}

// One of the site owner's recipes, as the page passes it (they aren't in the backend)
export interface OwnRecipe {
  id: string; title: string; tags: string[]; url: string; imageUrl: string | null; stepCount: number; ingredientCount: number;
}

interface Favorite { recipe: string; url: string; title: string; imageUrl: string | null; stepCount: number; ingredientCount: number; author: string }
// The site's own recipes (YAML) are Toffee's, as in the site name
const OWNER_NAME = 'טופי';

function FavoriteCard({ f, i, editable, count }: { f: Favorite; i: number; editable: boolean; count: number | undefined }) {
  const setFavorite = useSetFavorite();
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try { await setFavorite(f.recipe, false); } catch (err) { alert(errorText(err)); setBusy(false); }
  }
  return (
    <li className="ink">
      <a className="card-link" href={f.url}>
        <FavCount n={count} />
        {f.imageUrl ? (
          <img className="photo" src={f.imageUrl} alt="" loading="lazy" />
        ) : (
          <div className="photo" style={{ background: PLACEHOLDER_COLORS[i % 3] }} aria-hidden="true">{f.title[0]}</div>
        )}
        <div className="text">
          <h2>{f.title}</h2>
          <p>{f.ingredientCount} מצרכים · {f.stepCount} שלבים</p>
          <p>מתכון של {f.author}</p>
        </div>
      </a>
      {editable && (
        <div className="card-actions">
          <button type="button" className="ink" disabled={busy} onClick={remove}>הסרה מהמועדפים</button>
        </div>
      )}
    </li>
  );
}

type FavoriteRows = NonNullable<ReturnType<typeof useFavorites>>;

// The signed-in user's favourites on their own page, with "remove"
function Favorites({ own, shown }: { own: OwnRecipe[]; shown: boolean }) {
  const favorites = useFavorites();
  const note = shown ? 'מוצגים בעמוד שלך לכל מי שיש לו את הקישור.' : 'רק את/ה רואה אותם. אפשר להציג אותם לאחרים ב"עריכת פרטים".';
  return <FavoriteList own={own} favorites={favorites} editable note={note} />;
}

// Someone's favourites on their page, as anyone sees them
function TheirFavorites({ own, profileId }: { own: OwnRecipe[]; profileId: string }) {
  const favorites = useFavoritesOf(profileId);
  if (!favorites?.length) return null;
  return <FavoriteList own={own} favorites={favorites} editable={false} />;
}

function FavoriteList({ own, favorites, editable, note }: { own: OwnRecipe[]; favorites: FavoriteRows | undefined; editable: boolean; note?: string }) {
  const counts = useFavoriteCounts(favorites?.map((f) => f.recipe) ?? []);
  if (favorites === undefined) return null;
  const byId = new Map(own.map((r) => [r.id, r]));
  const list: Favorite[] = favorites.flatMap((f): Favorite[] => {
    if (f.card) return [{ recipe: f.recipe, url: recipeUrl(f.recipe), ...f.card }];
    const r = byId.get(f.recipe);
    return r ? [{ recipe: f.recipe, ...r, author: OWNER_NAME }] : []; // a recipe that no longer exists
  });
  return (
    <section className="favorites">
      <h2 className="page-title">מתכונים מועדפים</h2>
      {note && <p className="page-sub">{note}</p>}
      {list.length === 0 ? (
        <p className="message">עוד אין לך מתכונים מועדפים. אפשר להוסיף מתכון בלב שבעמוד שלו.</p>
      ) : (
        <ul className="recipe-cards">{list.map((f, i) => <FavoriteCard key={f.recipe} f={f} i={i} editable={editable} count={counts?.[f.recipe]} />)}</ul>
      )}
    </section>
  );
}

// Delete everything: asks twice, the second time for the word "מחיקה"
function DeleteAccount({ count }: { count: number }) {
  const deleteAccount = useDeleteAccount();
  const [busy, setBusy] = useState(false);
  async function click() {
    const what = count ? `החשבון שלך ו-${count} המתכונים שלך, עם התמונות,` : 'החשבון שלך';
    if (!confirm(`${what} יימחקו לצמיתות. אי אפשר לבטל את זה. להמשיך?`)) return;
    if (prompt('כדי לאשר, כתבו: מחיקה')?.trim() !== 'מחיקה') return;
    setBusy(true);
    try {
      await deleteAccount();
      location.href = import.meta.env.BASE_URL;
    } catch (err) {
      alert(errorText(err));
      setBusy(false);
    }
  }
  return (
    <section className="danger-zone">
      <p>
        <a href={privacyUrl()}>מה נשמר עליך באתר</a> ·{' '}
        <button type="button" className="link danger" disabled={busy} onClick={click}>מחיקת החשבון וכל המתכונים שלי</button>
      </p>
    </section>
  );
}

// The owner's view of their page: everything others see, plus what only they may do
function OwnerView({ own, me }: { own: OwnRecipe[]; me: Me }) {
  const recipes = useMyRecipes();
  const counts: Counts = useFavoriteCounts(recipes?.map((r) => r.slug) ?? []);
  return (
    <>
      <div className="owner-bar">
        {me.recipeCount < me.recipeQuota && (
          <a className="ink button-link primary icon" href={editUrl()} aria-label="מתכון חדש" title="מתכון חדש">{PLUS_ICON}</a>
        )}
        <Settings me={me} />
        <ShareButton url={profileUrl(me.profileId)} title={`המתכונים של ${me.name}`} label="שיתוף העמוד" icon />
      </div>
      {recipes?.some((r) => r.status === 'waiting') && <PushAsk />}
      <Space count={me.recipeCount} quota={me.recipeQuota} requested={me.spaceRequested} />
      <ViewSwitch />
      {recipes === undefined ? (
        <p className="message">טוען…</p>
      ) : recipes.length === 0 ? (
        <p className="message">עוד אין לך מתכונים. אפשר להתחיל ב"מתכון חדש".</p>
      ) : (
        <ul className="recipe-cards">
          {recipes.map((r, i) => <Card key={r.slug} r={r} i={i} count={counts?.[r.slug]} />)}
        </ul>
      )}
      <Favorites own={own} shown={me.favoritesPublic} />
      <MyCooks />
      {recipes !== undefined && <DeleteAccount count={recipes.length} />}
    </>
  );
}

// What everyone else sees: the user's recipes that aren't hidden
function PublicView({ profile, profileId, own, signedIn }: { profile: NonNullable<ReturnType<typeof useProfile>>; profileId: string; own: OwnRecipe[]; signedIn: boolean }) {
  const counts: Counts = useFavoriteCounts(profile.recipes.map((r) => r.slug));
  const n = profile.recipes.length;
  return (
    <>
      <CookHeart profileId={profileId} hearts={profile.hearts ?? 0} signedIn={signedIn} />
      <p className="page-sub">{n === 0 ? 'עוד אין כאן מתכונים' : n === 1 ? 'מתכון אחד' : `${n} מתכונים`}</p>
      {n > 0 && <ViewSwitch />}
      <ul className="recipe-cards">
        {profile.recipes.map((r, i) => (
          <li key={r.slug} className="ink">
            <a className="card-link" href={recipeUrl(r.slug)}>
              <FavCount n={counts?.[r.slug]} />
              {r.imageUrl ? (
                <img className="photo" src={r.imageUrl} alt="" loading="lazy" />
              ) : (
                <div className="photo" style={{ background: PLACEHOLDER_COLORS[i % 3] }} aria-hidden="true">{r.title[0]}</div>
              )}
              <div className="text">
                <h2>{r.title}</h2>
                <p>{r.ingredientCount} מצרכים · {r.stepCount} שלבים</p>
                <p className="tags">{r.tags.map((t) => <span key={t}>{t}</span>)}</p>
              </div>
            </a>
          </li>
        ))}
      </ul>
      <TheirFavorites own={own} profileId={profileId} />
      <TheirCooks profileId={profileId} />
    </>
  );
}

// "המתכונים של <name>" under the logo, and in the tab
function useTitle(name: string | undefined) {
  useEffect(() => {
    if (!name) return;
    document.querySelector('.site .name')!.textContent = `המתכונים של ${name}`;
    document.title = `המתכונים של ${name} | המתכונים של טופי`;
  }, [name]);
}

// /u/?id=…: a user's page. Their own shows their recipes with what they can do with them;
// /u/ alone is the signed-in user's own page (or a sign-in).
function Page({ own }: { own: OwnRecipe[] }) {
  const id = new URLSearchParams(location.search).get('id');
  const { isLoading, me } = useSession();
  const mine = !!me && (!id || id === me.profileId);
  const profile = useProfile(!isLoading && !mine && id ? id : null);
  useEffect(() => {
    if (me && !id) history.replaceState(null, '', profileUrl(me.profileId));
  }, [me?.profileId]);
  useTitle(mine ? me!.name : profile?.name);
  useEffect(() => {
    if (!isLoading && !me && !id) document.querySelector('.site .name')!.textContent = 'המתכונים שלי';
  }, [isLoading, me]);

  if (isLoading) return <p className="message">טוען…</p>;
  if (mine) return <OwnerView own={own} me={me!} />;
  if (!id) return <SignInGate>{null}</SignInGate>;
  if (profile === undefined) return <p className="message">טוען…</p>;
  if (profile === null) return <p className="message">העמוד לא נמצא. אולי הקישור שגוי.</p>;
  return <PublicView profile={profile} profileId={id} own={own} signedIn={!!me} />;
}

export default function UserPage({ own }: { own: OwnRecipe[] }) {
  return <Backend><Page own={own} /></Backend>;
}
