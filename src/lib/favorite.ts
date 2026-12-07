// The heart on recipe pages: adds the recipe to the reader's favourites (listed on המתכונים שלי).
// Signed out, it offers to sign in; the sign-in page then adds it and comes back here.
import { isFavorite, setFavorite, signInForFavoriteUrl } from './api';

export function enableFavorite(button: HTMLButtonElement, recipe: string) {
  let on = false;
  const show = (value: boolean) => {
    on = value;
    button.setAttribute('aria-pressed', String(on));
    const label = on ? 'הסרה מהמועדפים' : 'הוספה למועדפים';
    button.setAttribute('aria-label', label);
    button.title = label;
  };
  show(false);
  isFavorite(recipe).then((v) => { if (v !== null) show(v); }, () => {});

  button.addEventListener('click', async () => {
    const next = !on;
    show(next);
    button.disabled = true;
    try {
      if (!(await setFavorite(recipe, next))) { show(!next); askToSignIn(recipe); }
    } catch (e) {
      show(!next);
      const data = (e as { data?: unknown })?.data;
      alert(typeof data === 'string' ? data : 'לא הצלחנו לשמור. נסו שוב.');
    }
    button.disabled = false;
  });
}

function askToSignIn(recipe: string) {
  const dialog = document.createElement('dialog');
  dialog.className = 'fav-dialog ink';
  dialog.innerHTML = `<p>כדי לשמור מתכונים במועדפים צריך להתחבר.</p>
    <p class="row"><a class="ink button-link primary"></a><button type="button" class="ink">ביטול</button></p>`;
  const go = dialog.querySelector('a')!;
  go.textContent = 'התחברות עם Google';
  go.href = signInForFavoriteUrl(recipe);
  dialog.querySelector('button')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // a tap outside
  document.body.append(dialog);
  dialog.showModal();
}
