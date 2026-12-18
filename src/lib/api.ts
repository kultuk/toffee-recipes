// The site's only door to the backend for pages without login (recipe and profile links).
// Pages that need login use src/islands/backend.tsx. Keeping every call here and there
// means a move away from Convex rewrites these two files and convex/, not the pages.
import type { Variant } from './variants';
import { ConvexHttpClient } from 'convex/browser';
import { api } from '../../convex/_generated/api';
import type { FunctionReturnType } from 'convex/server';
import type { Step } from './table';

export type Status = 'link' | 'waiting' | 'public' | 'hidden';
export interface UserRecipe {
  slug: string;
  title: string;
  tags: string[];
  steps: Step[];
  imageUrl: string | null;
  status: Status;
  updatedAt: number;
  author: { name: string; profileId: string };
  variants?: Variant[];
  baseName?: string;
}
export type Profile = NonNullable<FunctionReturnType<typeof api.recipes.profile>>;
export type RecipeCard = Profile['recipes'][number];

let client: ConvexHttpClient | undefined;
const convex = () => (client ??= new ConvexHttpClient(import.meta.env.PUBLIC_CONVEX_URL));

// The reader's login, for what only they may see: their own hidden recipe, or, for the site's
// managers, any hidden recipe or blocked user's page. The React islands keep the session in
// localStorage; this reads it (refreshing it when it has expired) only after the public answer was "not found".
let login: Promise<ConvexHttpClient | null> | undefined;
const signedIn = () => (login ??= loadLogin().catch(() => null));
// The session the React islands keep in localStorage, for pages without React
async function authClient(http: ConvexHttpClient) {
  const { AuthClient, defaultStorage } = await import('@convex-dev/auth/browser');
  const auth = new AuthClient({
    mode: 'spa',
    storage: defaultStorage(),
    storageNamespace: http.url,
    authApi: {
      refreshSession: (refreshToken) => http.mutation(api.auth.refreshSession, { refreshToken }),
      signOut: async (refreshToken) => { await http.mutation(api.auth.signOut, { refreshToken }); },
    },
  });
  await auth.init();
  return auth;
}

// Sign out from any page (the header's "התנתקות")
export async function signOut() {
  const http = new ConvexHttpClient(import.meta.env.PUBLIC_CONVEX_URL);
  // This device stops getting the user's notifications
  try {
    const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
    if (sub) {
      await http.mutation(api.push.unsubscribe, { endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
  } catch { /* signing out matters more */ }
  const auth = await authClient(http);
  try { await auth.signOut(); } finally { auth.dispose(); }
  localStorage.removeItem('toffee.profileId');
  localStorage.removeItem('toffee.admin');
}

async function loadLogin(): Promise<ConvexHttpClient | null> {
  if (!localStorage.getItem('toffee.profileId')) return null;
  const http = new ConvexHttpClient(import.meta.env.PUBLIC_CONVEX_URL);
  const auth = await authClient(http);
  try {
    let token = await auth.fetchAccessToken({ forceRefreshToken: false });
    if (token && expired(token)) token = await auth.fetchAccessToken({ forceRefreshToken: true });
    if (!token) return null;
    http.setAuth(token);
    return http;
  } finally {
    auth.dispose();
  }
}

function expired(jwt: string): boolean {
  try {
    const { exp } = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return exp * 1000 < Date.now() + 30_000;
  } catch {
    return true;
  }
}

export async function getRecipe(slug: string): Promise<UserRecipe | null> {
  const r = await convex().query(api.recipes.get, { slug });
  if (r) return r;
  return (await (await signedIn())?.query(api.recipes.get, { slug })) ?? null;
}

export type PublishedRecipe = FunctionReturnType<typeof api.recipes.published>[number];

// At build time: the user recipes the owner approved, as approved. None when no backend is set.
let published: Promise<PublishedRecipe[]> | undefined;
export function getPublished(): Promise<PublishedRecipe[]> {
  if (!import.meta.env.PUBLIC_CONVEX_URL) return Promise.resolve([]);
  return (published ??= convex().query(api.recipes.published, {}));
}

// A reader's report about a recipe; resolves to an error message, or null when sent
export async function reportRecipe(slug: string, reason: string): Promise<string | null> {
  try {
    await convex().mutation(api.reports.report, { slug, reason });
    return null;
  } catch (e) {
    const data = (e as { data?: unknown }).data;
    return typeof data === 'string' ? data : 'השליחה לא הצליחה. נסו שוב.';
  }
}

// How many people favourite each recipe, for the hearts on cards; recipes with none are left out
export async function getFavoriteCounts(recipes: string[]): Promise<Record<string, number>> {
  if (!recipes.length) return {};
  return await convex().query(api.favorites.counts, { recipes: recipes.slice(0, 500) });
}

// Favourites, for the heart on recipe pages. null: the reader isn't signed in.
export async function isFavorite(recipe: string): Promise<boolean | null> {
  const client = await signedIn();
  return client ? await client.query(api.favorites.has, { recipe }) : null;
}

// false when the reader turned out not to be signed in (e.g. the session ended)
export async function setFavorite(recipe: string, on: boolean): Promise<boolean> {
  const client = await signedIn();
  if (!client) return false;
  await client.mutation(api.favorites.set, { recipe, on });
  return true;
}

export type PersonalRecipe = FunctionReturnType<typeof api.recipes.personal>[number];

// For the main page's tag view: the reader's own recipes and other users' ones they favourite.
// None when not signed in.
export async function getPersonalRecipes(): Promise<PersonalRecipe[]> {
  const client = await signedIn();
  return client ? await client.query(api.recipes.personal, {}) : [];
}

const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
export const recipeUrl = (slug: string) => `${base}r/?id=${slug}`;
export const profileUrl = (profileId: string) => `${base}u/?id=${profileId}`;
export const myUrl = () => `${base}u/`; // the signed-in user's own page
export const privacyUrl = () => `${base}privacy/`;
// Sign in, add the recipe to the favourites, and come back to its page
export const signInForFavoriteUrl = (recipe: string) =>
  `${base}signin/?${new URLSearchParams({ fav: recipe, back: location.pathname + location.search, t: String(Date.now()) })}`;
// Sign in and come back to this page
export const signInUrl = () => `${base}signin/?${new URLSearchParams({ back: location.pathname + location.search, t: String(Date.now()) })}`;
export const editUrl = (slug?: string) => `${base}edit/${slug ? `?id=${slug}` : ''}`;

export const STATUS_TEXT: Record<Status, string> = {
  link: 'בקישור בלבד',
  waiting: 'ממתין לאישור לעמוד הראשי',
  public: 'בעמוד הראשי',
  hidden: 'מוסתר',
};

export const dateText = (ms: number) =>
  new Date(ms).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' });

// The full address, for copying or sharing a link
export const absolute = (path: string) => new URL(path, location.origin).href;

// Share a link with the phone's share sheet, or copy it. Resolves to 'copied' when copied.
export async function shareLink(url: string, title: string): Promise<'shared' | 'copied' | 'failed'> {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title, url }); return 'shared'; } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared'; // the reader closed the share sheet
    }
  }
  return (await copyText(url)) ? 'copied' : 'failed';
}

// Copies text, with the old selection-based copy where the clipboard API is refused
export async function copyText(text: string): Promise<boolean> {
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
