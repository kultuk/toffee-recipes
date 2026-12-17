// Recipe lists on a phone: one card per row, or 3 per row ("grid": photo and name only).
// The choice is kept on the device and set as a class on <html>, before the page draws (Base.astro), so lists
// don't jump. Main page (index.astro) and user pages (cards.css) style `html.view-grid`; only below 48rem.
export type View = 'one' | 'grid';
export const VIEW_KEY = 'toffee.view';

export const currentView = (): View => (document.documentElement.classList.contains('view-grid') ? 'grid' : 'one');

export function setView(view: View) {
  document.documentElement.classList.toggle('view-grid', view === 'grid');
  try { localStorage.setItem(VIEW_KEY, view); } catch { /* private mode: for this page only */ }
}

// The two icons: one large square, and 6 small ones
export const ONE_ICON = '<rect x="4" y="4" width="16" height="16" rx="1.5"/>';
export const GRID_ICON =
  '<rect x="2.5" y="5" width="5" height="5" rx="1"/><rect x="9.5" y="5" width="5" height="5" rx="1"/><rect x="16.5" y="5" width="5" height="5" rx="1"/>' +
  '<rect x="2.5" y="14" width="5" height="5" rx="1"/><rect x="9.5" y="14" width="5" height="5" rx="1"/><rect x="16.5" y="14" width="5" height="5" rx="1"/>';
