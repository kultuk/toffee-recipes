import { getAuthUserId } from '@convex-dev/auth/server';
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { ConvexError, v } from 'convex/values';
import { vGoogleProfile } from '@convex-dev/auth/methods/google/server';
import { randomId } from './ids';
import { components } from './_generated/api';
import { deleteRecipe, rebuildSoon } from './recipes';
import { dropFavorite } from './favorites';
import { limit } from './limits';
import { dropDevices, notify } from './push';
import { dropCooks } from './cooks';

const method = v.object({ name: v.literal('google'), profile: vGoogleProfile });

// A new user may have this many recipes (few, so opening many accounts gains little); each approved
// request for more space adds RECIPE_QUOTA_STEP
export const RECIPE_QUOTA_START = 10;
export const RECIPE_QUOTA_STEP = 50;
const ADMIN_QUOTA = 1000; // the site's managers aren't held by the start quota
export const quotaOf = (user: Doc<'users'>) => Math.max(user.recipeQuota ?? RECIPE_QUOTA_START, user.admin ? ADMIN_QUOTA : 0);
// Kept on the user (+1 on a new recipe, -1 on a deleted one) so the users list doesn't read every recipe
export const recipeCount = (user: Doc<'users'>) => user.recipeCount ?? 0;
export async function countRecipe(ctx: MutationCtx, userId: Id<'users'>, delta: 1 | -1) {
  const user = await ctx.db.get('users', userId);
  if (user) await ctx.db.patch('users', userId, { recipeCount: Math.max(0, recipeCount(user) + delta) });
}

// Count every user's recipes again (for users from before the count was kept):
// npx convex run users:recount
export const recount = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    for await (const user of ctx.db.query('users')) {
      const rows = await ctx.db.query('recipes').withIndex('by_authorId', (q) => q.eq('authorId', user._id)).collect();
      await ctx.db.patch('users', user._id, { recipeCount: rows.length });
    }
    return null;
  },
});

export const createUser = internalMutation({
  args: { method },
  returns: v.id('users'),
  handler: async (ctx, { method: { profile } }) => {
    // Shown on the sign-in page (src/islands/SignIn.tsx)
    try { await limit(ctx, 'siteNewUser'); } catch { throw new ConvexError('היום נפתחו כבר הרבה חשבונות חדשים. נסו שוב מחר.'); }
    return await ctx.db.insert('users', {
      name: profile.name?.trim() || 'בשלן/ית',
      email: profile.emailVerified ? profile.email : undefined,
      picture: profile.picture,
      profileId: randomId(),
    });
  },
});

// Keep the email and picture current; the name is the user's to change
export const onSignIn = internalMutation({
  args: { method, userId: v.id('users') },
  returns: v.null(),
  handler: async (ctx, { method: { profile }, userId }) => {
    if ((await ctx.db.get('users', userId))?.blocked) throw new ConvexError('החשבון חסום');
    await ctx.db.patch('users', userId, {
      email: profile.emailVerified ? profile.email : undefined,
      picture: profile.picture,
    });
    return null;
  },
});

// The signed-in user; null when signed out or blocked
export async function currentUser(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  const user = userId ? await ctx.db.get('users', userId) : null;
  return user?.blocked ? null : user;
}

// End every session of a user
export async function signOutEverywhere(ctx: MutationCtx, userId: Id<'users'>) {
  const sessions = await ctx.runQuery(components.auth.public.listSessions, { userId });
  await ctx.runMutation(components.auth.public.revokeSessions, { sessionIds: sessions.map((s) => s.sessionId) });
}

export const me = query({
  args: {},
  returns: v.union(v.null(), v.object({
    name: v.string(),
    profileId: v.string(),
    picture: v.optional(v.string()),
    admin: v.boolean(),
    recipeCount: v.number(),
    recipeQuota: v.number(),
    spaceRequested: v.boolean(),
    favoritesPublic: v.boolean(),
  })),
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) return null;
    return {
      name: user.name,
      profileId: user.profileId,
      picture: user.picture,
      admin: !!user.admin,
      recipeCount: recipeCount(user),
      recipeQuota: quotaOf(user),
      spaceRequested: user.spaceRequestedAt !== undefined,
      favoritesPublic: !!user.favoritesPublic,
    };
  },
});

// The user's settings, from the form on their page: the name shown on their page and recipes,
// and whether others see their favourites there
export const saveSettings = mutation({
  args: { name: v.string(), favoritesPublic: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { name, favoritesPublic }) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError('צריך להתחבר');
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) throw new ConvexError('השם ריק');
    if (clean.length > 40) throw new ConvexError('השם ארוך מדי');
    await ctx.db.patch('users', user._id, { name: clean, favoritesPublic });
    return null;
  },
});

// Make a user the site owner (run from the command line: npx convex run users:setAdmin '{"profileId":"…"}')
export const setAdmin = internalMutation({
  args: { profileId: v.string(), admin: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { profileId, admin = true }) => {
    const user = await ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', profileId)).unique();
    if (!user) throw new ConvexError('no such user');
    await ctx.db.patch('users', user._id, { admin });
    return null;
  },
});

// A user's recipes, their photos and the user's favourites; returns whether one was on the main page
export async function deleteUserContent(ctx: MutationCtx, user: Doc<'users'>) {
  let wasPublic = false;
  for await (const r of ctx.db.query('recipes').withIndex('by_authorId', (q) => q.eq('authorId', user._id))) {
    wasPublic ||= r.status === 'public';
    await deleteRecipe(ctx, r);
  }
  for await (const fav of ctx.db.query('favorites').withIndex('by_user_recipe', (q) => q.eq('userId', user._id))) {
    await dropFavorite(ctx, fav);
  }
  await dropDevices(ctx, user._id);
  await dropCooks(ctx, user._id);
  return wasPublic;
}

// Delete the signed-in user: their recipes and photos, their profile, and their sign-in records
export const deleteAccount = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError('צריך להתחבר');
    if (await deleteUserContent(ctx, user)) await rebuildSoon(ctx);
    await ctx.runMutation(components.authGoogle.provider.deleteUser, { userId: user._id });
    await signOutEverywhere(ctx, user._id);
    await ctx.db.delete('users', user._id);
    return null;
  },
});

// Ask the owner for room for more recipes; possible once the user has used all of it
export const requestSpace = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError('צריך להתחבר');
    if (recipeCount(user) < quotaOf(user)) throw new ConvexError('עוד יש לך מקום למתכונים');
    if (user.spaceRequestedAt === undefined) {
      await ctx.db.patch('users', user._id, { spaceRequestedAt: Date.now() });
      await notify(ctx, 'admins', { title: 'בקשה למקום למתכונים נוספים', body: user.name, path: 'admin/' }, user._id);
    }
    return null;
  },
});
