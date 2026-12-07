// /signin/?back=<path>[&fav=<recipe>]: "התחברות" in the header, or the heart on a recipe page
// for a signed-out reader. Starts the Google sign-in at once (the reader already chose to), then
// adds the recipe to their favourites, if any, and goes back.
import { useEffect, useState } from 'react';
import { Backend, errorText, useSession, useSetFavorite, useSignIn } from './backend';
import { errorMessage } from './SignIn';

const STARTED = 'toffee.favSignIn';

// Only a page of this site, so the link can't send the reader elsewhere
function backUrl(back: string | null): string {
  const home = import.meta.env.BASE_URL;
  try {
    const url = new URL(back ?? home, location.origin);
    // Not back to this sign-in page, which would sign in again
    if (url.origin !== location.origin || url.pathname.startsWith(`${home.replace(/\/?$/, '/')}signin`)) return home;
    return url.pathname + url.search;
  } catch {
    return home;
  }
}

function Page() {
  const params = new URLSearchParams(location.search);
  const fav = params.get('fav');
  const back = backUrl(params.get('back'));
  // Start the sign-in once per tap on the heart: coming back from Google without a session shows the button
  const attempt = params.get('t') ?? '';
  const started = sessionStorage.getItem(STARTED) === attempt;
  const { isLoading, me } = useSession();
  const { signIn, error } = useSignIn();
  const setFavorite = useSetFavorite();
  const [failed, setFailed] = useState('');

  useEffect(() => {
    if (isLoading) return;
    if (me) {
      sessionStorage.removeItem(STARTED);
      (fav ? setFavorite(fav, true) : Promise.resolve(null))
        .then(() => location.replace(back), (e) => setFailed(errorText(e)));
    } else if (!started && !error) {
      sessionStorage.setItem(STARTED, attempt);
      signIn();
    }
  }, [isLoading, me?.profileId]);

  const backText = fav ? 'חזרה למתכון' : 'חזרה';
  if (failed) return <div className="signin ink"><p>{failed}</p><a className="ink button-link" href={back}>{backText}</a></div>;
  if (isLoading || me || (!started && !error)) return <p className="message">מתחברים…</p>;
  return (
    <div className="signin ink">
      <h1>התחברות</h1>
      <p>{fav ? 'כדי לשמור מתכונים במועדפים צריך להתחבר.' : 'התחברות מאפשרת לכתוב מתכונים ולשמור מתכונים במועדפים.'}</p>
      <button type="button" className="ink primary" onClick={() => signIn()}>התחברות עם Google</button>{' '}
      <a className="ink button-link" href={back}>{backText}</a>
      {error && <p className="error" role="alert">{errorMessage(error)}</p>}
    </div>
  );
}

export default function FavoriteSignIn() {
  return <Backend><Page /></Backend>;
}
