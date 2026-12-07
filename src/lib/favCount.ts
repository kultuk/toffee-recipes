// The little heart on recipe cards with how many people favourite the recipe (private favourites too).
// Drawn by the main page's script (favCountElement) and by the React cards (FavCount in UserPage.tsx), the same way.
export const HEART_PATH =
  'M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.9 1.2-1.8 2.8-2.9 4.8-2.9 3.6 0 5.5 3.5 4.4 6.7-1.7 4.7-9.2 9.3-9.2 9.3z';

export const favCountLabel = (n: number) => (n === 1 ? 'אדם אחד שמר/ה במועדפים' : `${n} אנשים שמרו במועדפים`);

export function favCountElement(n: number): HTMLElement {
  const el = document.createElement('span');
  el.className = 'fav-count';
  el.title = el.ariaLabel = favCountLabel(n);
  el.setAttribute('role', 'img');
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${HEART_PATH}"/></svg>`;
  el.append(String(n));
  return el;
}
