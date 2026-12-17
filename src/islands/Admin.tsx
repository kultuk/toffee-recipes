// The owner's page: approve recipes for the main page, take them off, hide them
import { useState } from 'react';
import { Backend, errorText, useAdminActions, useAdminOverview, useAdminUsers, useSession, useSiteLimits, useSpaceRequests, useStorage } from './backend';
import { SignInGate } from './SignIn';
import { PushSwitch } from './Push';
import { dateText, profileUrl, recipeUrl } from '../lib/api';
import { PLACEHOLDER_COLORS } from '../lib/cards';

type Overview = NonNullable<ReturnType<typeof useAdminOverview>>;
type Item = Overview['waiting'][number];
type Report = Overview['reports'][number];

const KIND_TEXT: Record<Item['kind'], string> = {
  new: 'מבקש להופיע בעמוד הראשי',
  change: 'שינויים במתכון שכבר בעמוד הראשי',
  public: 'בעמוד הראשי',
  hidden: 'מוסתר',
};

function Row({ item, i }: { item: Item; i: number }) {
  const actions = useAdminActions();
  const [busy, setBusy] = useState(false);
  // The version the owner opened (the list updates live; the opened page doesn't): approve only that one
  const [seen, setSeen] = useState<number | null>(null);
  const run = (f: () => Promise<unknown>) => async () => {
    setBusy(true);
    try { await f(); } catch (err) { alert(errorText(err)); }
    setBusy(false);
  };
  const reject = run(async () => {
    const note = prompt('סיבה (תוצג לכותב/ת המתכון, לא חובה):');
    if (note !== null) await actions.reject(item.slug, note);
  });
  const hide = run(async () => {
    if (confirm(`להסתיר את "${item.title}"? רק הכותב/ת יוכלו לראות אותו.`)) await actions.hide(item.slug, true);
  });
  return (
    <li className="ink">
      <a className="card-link" href={recipeUrl(item.slug)} target="_blank" onClick={() => setSeen(item.updatedAt)}>
        {item.imageUrl ? (
          <img className="photo" src={item.imageUrl} alt="" loading="lazy" />
        ) : (
          <div className="photo" style={{ background: PLACEHOLDER_COLORS[i % 3] }} aria-hidden="true">{item.title[0]}</div>
        )}
        <div className="text">
          <h2>{item.title}</h2>
          <p>מאת {item.author} · עודכן ב-{dateText(item.updatedAt)}</p>
          <span className={`status ${item.kind === 'hidden' ? 'hidden' : item.kind === 'public' ? 'public' : 'waiting'}`}>{KIND_TEXT[item.kind]}</span>
        </div>
      </a>
      <div className="card-actions">
        {(item.kind === 'new' || item.kind === 'change') && (
          <>
            <button type="button" className="ink primary" disabled={busy} onClick={run(() => actions.approve(item.slug, seen ?? item.updatedAt))}>אישור</button>
            <button type="button" className="ink" disabled={busy} onClick={reject}>דחייה</button>
          </>
        )}
        {item.kind === 'public' && (
          <button type="button" className="ink" disabled={busy} onClick={run(() => actions.takeOff(item.slug))}>הורדה מהעמוד הראשי</button>
        )}
        {item.kind === 'hidden' ? (
          <button type="button" className="ink" disabled={busy} onClick={run(() => actions.hide(item.slug, false))}>ביטול ההסתרה</button>
        ) : (
          <button type="button" className="ink danger" disabled={busy} onClick={hide}>הסתרה</button>
        )}
      </div>
    </li>
  );
}

// A reader's report: hide the recipe, or dismiss the report
function ReportRow({ report }: { report: Report }) {
  const actions = useAdminActions();
  const [busy, setBusy] = useState(false);
  const run = (f: () => Promise<unknown>) => async () => {
    setBusy(true);
    try { await f(); } catch (err) { alert(errorText(err)); }
    setBusy(false);
  };
  const hidden = report.recipe.kind === 'hidden';
  return (
    <li className="report ink">
      <p>
        <a href={recipeUrl(report.recipe.slug)} target="_blank">{report.recipe.title}</a> מאת {report.recipe.author}
        {hidden && ' (כבר מוסתר)'} · {dateText(report.at)}
      </p>
      <blockquote>{report.reason}</blockquote>
      <div className="row">
        {!hidden && (
          <button type="button" className="ink danger" disabled={busy} onClick={run(async () => {
            await actions.hide(report.recipe.slug, true);
            await actions.dismissReport(report.id);
          })}>הסתרת המתכון</button>
        )}
        <button type="button" className="ink" disabled={busy} onClick={run(() => actions.dismissReport(report.id))}>סגירת הדיווח</button>
      </div>
    </li>
  );
}

type SpaceRequest = NonNullable<ReturnType<typeof useSpaceRequests>>[number];

// A user who filled their space and asks for room for 50 more recipes
function SpaceRow({ req }: { req: SpaceRequest }) {
  const actions = useAdminActions();
  const [busy, setBusy] = useState(false);
  const answer = (approve: boolean) => async () => {
    setBusy(true);
    try { await actions.answerSpace(req.profileId, approve); } catch (err) { alert(errorText(err)); }
    setBusy(false);
  };
  return (
    <li className="report ink">
      <p>
        <a href={profileUrl(req.profileId)} target="_blank">{req.name}</a> · {req.recipes} מתוך {req.recipeQuota} מתכונים · {dateText(req.at)}
      </p>
      <div className="row">
        <button type="button" className="ink primary" disabled={busy} onClick={answer(true)}>אישור (עוד 50)</button>
        <button type="button" className="ink" disabled={busy} onClick={answer(false)}>דחייה</button>
      </div>
    </li>
  );
}

const sizeText = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.max(bytes / 1e6, bytes ? 0.01 : 0).toFixed(bytes >= 1e8 ? 0 : 2)} MB`;

function StorageLine() {
  const storage = useStorage();
  if (!storage) return null;
  return <p className="page-sub">תמונות שמורות: {storage.files}, בנפח {sizeText(storage.bytes)} (בתוכנית החינמית יש 1 GB).</p>;
}

// A notice when one of the site-wide daily limits (against many accounts) is used up
function SiteLimitsNotice() {
  const reached = useSiteLimits();
  if (!reached?.length) return null;
  return (
    <div className="site-limits" role="status">
      {reached.map((r) => (
        <p key={r.what}>
          הגענו לתקרה היומית של {r.what} ({r.rate} ביום). משתמשים מתבקשים לנסות שוב מחר; זה מתאפס בעוד
          {' '}{Math.max(1, Math.ceil(r.retryAfter / 3600000))} שעות. אם זה לא צפוי, כדאי לבדוק בלשונית "משתמשים" מי נרשם היום.
        </p>
      ))}
    </div>
  );
}

function Section({ title, items, empty }: { title: string; items: Item[]; empty: string }) {
  return (
    <section className="admin-section">
      <h2 className="page-title">{title} ({items.length})</h2>
      {items.length ? (
        <ul className="recipe-cards">{items.map((item, i) => <Row key={item.slug + item.kind} item={item} i={i} />)}</ul>
      ) : (
        <p className="page-sub">{empty}</p>
      )}
    </section>
  );
}

type User = NonNullable<ReturnType<typeof useAdminUsers>>[number];

function UserRow({ user }: { user: User }) {
  const actions = useAdminActions();
  const [busy, setBusy] = useState(false);
  async function toggle() {
    const sure = user.blocked
      ? confirm(`לבטל את החסימה של ${user.name}? המתכונים יחזרו להיות זמינים בקישור.`)
      : confirm(`לחסום את ${user.name}? לא יוכלו להתחבר, והמתכונים והעמוד שלהם יוסתרו מכולם (וירדו מהעמוד הראשי).`);
    if (!sure) return;
    setBusy(true);
    try { await actions.block(user.profileId, !user.blocked); } catch (err) { alert(errorText(err)); }
    setBusy(false);
  }
  async function wipe() {
    if (!confirm(`למחוק את כל ${user.recipes} המתכונים של ${user.name}, עם התמונות והמועדפים שלהם, ולחסום אותם? אי אפשר לבטל את המחיקה.`)) return;
    setBusy(true);
    try { await actions.deleteUserRecipes(user.profileId); } catch (err) { alert(errorText(err)); }
    setBusy(false);
  }
  return (
    <tr className={user.blocked ? 'blocked' : undefined}>
      <td><a href={profileUrl(user.profileId)} target="_blank">{user.name}</a>{user.admin && ' (מנהל)'}{user.blocked && ' · חסום'}</td>
      <td dir="ltr" className="email">{user.email ?? ''}</td>
      <td>{user.recipes} / {user.recipeQuota}{user.spaceRequested && ' · ביקש/ה עוד'}</td>
      <td>{dateText(user.joinedAt)}</td>
      <td>
        {!user.admin && (
          <span className="user-actions">
            <button type="button" className={`ink small${user.blocked ? '' : ' danger'}`} disabled={busy} onClick={toggle}>
              {user.blocked ? 'ביטול חסימה' : 'חסימה'}
            </button>
            {user.recipes > 0 && (
              <button type="button" className="ink small danger" disabled={busy} onClick={wipe}>מחיקת כל המתכונים וחסימה</button>
            )}
          </span>
        )}
      </td>
    </tr>
  );
}

function Users() {
  const users = useAdminUsers();
  if (!users) return <p className="message">טוען…</p>;
  return (
    <section className="admin-section">
      <p className="page-sub">{users.length} משתמשים. השם מקשר לעמוד של המשתמש.</p>
      <div className="users-scroll">
        <table className="users">
          <thead><tr><th>שם</th><th>אימייל</th><th>מתכונים</th><th>הצטרפות</th><th></th></tr></thead>
          <tbody>{users.map((u) => <UserRow key={u.profileId} user={u} />)}</tbody>
        </table>
      </div>
    </section>
  );
}

function Page() {
  const { me } = useSession();
  const data = useAdminOverview();
  const space = useSpaceRequests() ?? [];
  const [tab, setTab] = useState<'recipes' | 'users'>(() => (location.hash === '#users' ? 'users' : 'recipes'));
  const show = (t: 'recipes' | 'users') => { setTab(t); history.replaceState(null, '', t === 'users' ? '#users' : location.pathname); };
  if (!me) return null;
  if (!me.admin) return <p className="message">העמוד הזה רק למנהלי האתר.</p>;
  if (!data) return <p className="message">טוען…</p>;
  const tabs = (
    <p className="tabs" role="tablist">
      <button type="button" role="tab" className="ink" aria-selected={tab === 'recipes'} onClick={() => show('recipes')}>
        מתכונים{data.waiting.length + data.reports.length > 0 && ` (${data.waiting.length + data.reports.length})`}
      </button>
      <button type="button" role="tab" className="ink" aria-selected={tab === 'users'} onClick={() => show('users')}>
        משתמשים{space.length > 0 && ` (${space.length})`}
      </button>
    </p>
  );
  const push = (
    <div className="admin-push">
      <PushSwitch label="התראות במכשיר הזה: מתכונים שמחכים לאישור, דיווחים ובקשות למקום" />
    </div>
  );
  if (tab === 'users') {
    return (
      <>
        <h1 className="page-title">ניהול</h1>
        <SiteLimitsNotice />
        {push}
        {tabs}
        {space.length > 0 && (
          <section className="admin-section">
            <h2 className="page-title">בקשות למקום נוסף ({space.length})</h2>
            <ul className="reports">{space.map((r) => <SpaceRow key={r.profileId} req={r} />)}</ul>
          </section>
        )}
        <Users />
        <StorageLine />
      </>
    );
  }
  return (
    <>
      <h1 className="page-title">ניהול</h1>
      <SiteLimitsNotice />
      {push}
      {tabs}
      <p className="page-sub">מתכון שאושר מופיע בעמוד הראשי אחרי שהאתר נבנה מחדש, בדרך כלל תוך כמה דקות.</p>
      {data.reports.length > 0 && (
        <section className="admin-section">
          <h2 className="page-title">דיווחים ({data.reports.length})</h2>
          <ul className="reports">{data.reports.map((r) => <ReportRow key={r.id} report={r} />)}</ul>
        </section>
      )}
      <Section title="ממתינים לאישור" items={data.waiting} empty="אין מתכונים שממתינים." />
      <Section title="בעמוד הראשי" items={data.onMain} empty="עוד אין מתכונים של משתמשים בעמוד הראשי." />
      {data.hidden.length > 0 && <Section title="מוסתרים" items={data.hidden} empty="" />}
    </>
  );
}

export default function Admin() {
  return <Backend><SignInGate><Page /></SignInGate></Backend>;
}
