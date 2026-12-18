// The site's door to the backend for pages with login (React islands). Public pages use
// src/lib/api.ts. A move away from Convex rewrites these two files and convex/, not the pages.
import { useEffect, useState, type ReactNode } from 'react';
import { ConvexReactClient, useAction, useConvexAuth, useMutation, useQuery } from 'convex/react';
import { ConvexAuthProvider, useAuthActions } from '@convex-dev/auth/react';
import { useSignInWithGoogle } from '@convex-dev/auth/methods/google/react';
import { useOauth } from '@convex-dev/auth/methods/oauth/react';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import type { FunctionArgs, FunctionReturnType } from 'convex/server';

let client: ConvexReactClient | undefined;

// Wrap each island that uses the hooks below
export function Backend({ children }: { children: ReactNode }) {
  client ??= new ConvexReactClient(import.meta.env.PUBLIC_CONVEX_URL);
  return (
    <ConvexAuthProvider
      client={client}
      api={{ refreshSession: api.auth.refreshSession, signOut: api.auth.signOut, isAuthenticated: api.auth.isAuthenticated }}
    >
      {children}
    </ConvexAuthProvider>
  );
}

// Remembered so pages without React (recipe pages, the header) know who is signed in without
// loading the backend: "edit" for the author, the header's links. Only hints: the backend decides.
const PROFILE_KEY = 'toffee.profileId';
const ADMIN_KEY = 'toffee.admin';
const forget = () => { localStorage.removeItem(PROFILE_KEY); localStorage.removeItem(ADMIN_KEY); };

export type Me = NonNullable<FunctionReturnType<typeof api.users.me>>;

export function useSession() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : 'skip');
  useEffect(() => {
    if (me) {
      localStorage.setItem(PROFILE_KEY, me.profileId);
      if (me.admin) localStorage.setItem(ADMIN_KEY, '1'); else localStorage.removeItem(ADMIN_KEY);
    } else if (!isLoading && (!isAuthenticated || me === null)) {
      forget(); // signed out, or the session ended
    }
  }, [me?.profileId, me?.admin, isLoading, isAuthenticated, me === null]);
  return { isLoading: isLoading || (isAuthenticated && me === undefined), me: me ?? null };
}

// A user's page as others see it: null when there's none, undefined while loading
export function useProfile(profileId: string | null) {
  return useQuery(api.recipes.profile, profileId ? { profileId } : 'skip');
}

export function useSignIn() {
  const { signIn } = useSignInWithGoogle(api.auth);
  const { flowError } = useOauth();
  return { signIn: () => signIn({ redirectTo: location.href }), error: flowError };
}

export interface RecipeInput {
  slug?: string;
  title: string;
  tags: string[];
  steps: FunctionArgs<typeof api.recipes.save>['steps'];
  variants?: FunctionArgs<typeof api.recipes.save>['variants'];
  baseName?: string;
  photo?: Blob | null; // a new photo, null to remove it, undefined to keep it
}

// A recipe to edit: null when it doesn't exist or isn't the user's, undefined while loading
export function useOwnRecipe(slug: string | null) {
  const r = useQuery(api.recipes.get, slug ? { slug } : 'skip');
  if (!slug) return null;
  if (r === undefined) return undefined;
  return r && r.isMine ? r : null;
}

export function useSaveRecipe() {
  const save = useMutation(api.recipes.save);
  const upload = useAction(api.photos.upload);
  return async ({ photo, ...recipe }: RecipeInput): Promise<string> => {
    let imageId: Id<'_storage'> | null | undefined = photo === null ? null : undefined;
    if (photo) imageId = await upload({ bytes: await photo.arrayBuffer() });
    return await save({ ...recipe, imageId });
  };
}

export function useMyRecipes() {
  return useQuery(api.recipes.mine);
}

export function useSaveSettings() {
  const save = useMutation(api.users.saveSettings);
  return (settings: { name: string; favoritesPublic: boolean }) => save(settings);
}

export function useRequestSpace() {
  const request = useMutation(api.users.requestSpace);
  return () => request({});
}

export function useFavorites() {
  return useQuery(api.favorites.mine);
}

// How many people favourite each of these recipes (live)
export function useFavoriteCounts(recipes: string[]) {
  return useQuery(api.favorites.counts, recipes.length ? { recipes: recipes.slice(0, 500) } : 'skip');
}

// Another user's favourites, as their page shows them to anyone
export function useFavoritesOf(profileId: string) {
  return useQuery(api.favorites.of, { profileId });
}

export function useSetFavorite() {
  const set = useMutation(api.favorites.set);
  return (recipe: string, on: boolean) => set({ recipe, on });
}

export function useSuggest() {
  const suggest = useMutation(api.recipes.suggest);
  return (slug: string, on: boolean) => suggest({ slug, on });
}

// The owner's page
export function useAdminOverview() {
  return useQuery(api.admin.overview);
}

export function useSpaceRequests() {
  return useQuery(api.admin.spaceRequests);
}

export function useStorage() {
  return useQuery(api.admin.storage);
}

export function useAdminUsers() {
  return useQuery(api.admin.users);
}

export function useSiteLimits() {
  return useQuery(api.admin.siteLimits);
}

export function useAdminActions() {
  const approve = useMutation(api.admin.approve);
  const reject = useMutation(api.admin.reject);
  const takeOff = useMutation(api.admin.takeOff);
  const hide = useMutation(api.admin.hide);
  const dismiss = useMutation(api.admin.dismissReport);
  const block = useMutation(api.admin.block);
  const answerSpace = useMutation(api.admin.answerSpaceRequest);
  const deleteUserRecipes = useMutation(api.admin.deleteUserRecipes);
  return {
    deleteUserRecipes: (profileId: string) => deleteUserRecipes({ profileId }),
    answerSpace: (profileId: string, approve: boolean) => answerSpace({ profileId, approve }),
    block: (profileId: string, blocked: boolean) => block({ profileId, blocked }),
    dismissReport: (id: Id<'reports'>) => dismiss({ id }),
    approve: (slug: string, seen: number) => approve({ slug, seen }),
    reject: (slug: string, note: string) => reject({ slug, note }),
    takeOff: (slug: string) => takeOff({ slug }),
    hide: (slug: string, hidden: boolean) => hide({ slug, hidden }),
  };
}

export function useDeleteAccount() {
  const deleteAccount = useMutation(api.users.deleteAccount);
  const { signOut } = useAuthActions();
  return async () => {
    await deleteAccount({});
    forget();
    await signOut().catch(() => {}); // the session is already gone
  };
}

export function useRemoveRecipe() {
  const remove = useMutation(api.recipes.remove);
  return (slug: string) => remove({ slug });
}

// The message of an error thrown by the backend (ConvexError data), or a general one
export function errorText(e: unknown): string {
  const data = (e as { data?: unknown })?.data;
  return typeof data === 'string' ? data : 'משהו השתבש. נסו שוב.';
}

// Push notifications on this device (convex/push.ts). The service worker (production builds only) receives them.
// 'needs-install': an iPhone or iPad in the browser, where only the home-screen app can get them.
export type PushState = 'loading' | 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

async function worker() {
  if (!('serviceWorker' in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}

function keyBytes(base64url: string) {
  const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function usePush() {
  const publicKey = useQuery(api.push.publicKey);
  const subscribe = useMutation(api.push.subscribe);
  const unsubscribe = useMutation(api.push.unsubscribe);
  const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
  const [base, setBase] = useState<PushState>('loading');
  const saved = useQuery(api.push.has, endpoint ? { endpoint } : 'skip');

  async function look() {
    if (!('PushManager' in window) || !('Notification' in window)) {
      setBase(isIos() && !standalone() ? 'needs-install' : 'unsupported');
      return;
    }
    const reg = await worker();
    if (!reg) { setBase('unsupported'); return; }
    if (Notification.permission === 'denied') { setBase('denied'); return; }
    const sub = await reg.pushManager.getSubscription();
    setEndpoint(sub?.endpoint ?? null);
    setBase('off');
  }
  useEffect(() => { look(); }, []);

  async function enable() {
    if (!publicKey) throw new Error('אין מפתח להתראות');
    if ((await Notification.requestPermission()) !== 'granted') { await look(); return; }
    const reg = (await worker())!;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
    const json = sub.toJSON();
    await subscribe({ endpoint: sub.endpoint, p256dh: json.keys!.p256dh!, auth: json.keys!.auth! });
    setEndpoint(sub.endpoint);
  }

  async function disable() {
    const sub = await (await worker())?.pushManager.getSubscription();
    if (sub) {
      await unsubscribe({ endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
    setEndpoint(null);
  }

  const state: PushState =
    base !== 'off' ? base : publicKey === null ? 'unsupported' : publicKey === undefined || (endpoint && saved === undefined) ? 'loading' : endpoint && saved ? 'on' : 'off';
  return { state, enable, disable };
}

// Favourite users (convex/cooks.ts)
export function useCookHeart(profileId: string, signedIn: boolean) {
  const on = useQuery(api.cooks.has, signedIn ? { profileId } : 'skip');
  const set = useMutation(api.cooks.set);
  return { on, set: (value: boolean) => set({ profileId, on: value }) };
}

export function useMyCooks() {
  return useQuery(api.cooks.mine);
}

export function useCooksOf(profileId: string) {
  return useQuery(api.cooks.of, { profileId });
}
