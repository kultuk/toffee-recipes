// Favourite users ("בשלנים שאהבתי"): a heart on a user's page. Their recipes join the reader's main-page
// search (recipes.personal). Each user's count (`users.hearts`) is public; who gave the hearts is not.
// The list shows on the reader's page, and to anyone with its link if they show their favourites.
import { ConvexError, v } from 'convex/values';
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { currentUser, recipeCount } from './users';
import { limit } from './limits';

export const MAX_COOKS = 200;

const byProfileId = (ctx: QueryCtx, profileId: string) =>
  ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', profileId)).unique();

const row = (ctx: QueryCtx, userId: Id<'users'>, cook: Id<'users'>) =>
  ctx.db.query('favoriteUsers').withIndex('by_userId_and_cook', (q) => q.eq('userId', userId).eq('cook', cook)).unique();

async function countHeart(ctx: MutationCtx, cook: Id<'users'>, by: 1 | -1) {
  const user = await ctx.db.get('users', cook);
  if (user) await ctx.db.patch('users', cook, { hearts: Math.max(0, (user.hearts ?? 0) + by) });
}

// Whether the signed-in user has a heart on this user
export const has = query({
  args: { profileId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { profileId }) => {
    const user = await currentUser(ctx);
    const cook = await byProfileId(ctx, profileId);
    return !!user && !!cook && !!(await row(ctx, user._id, cook._id));
  },
});

export const set = mutation({
  args: { profileId: v.string(), on: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { profileId, on }) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError('צריך להתחבר');
    const cook = await byProfileId(ctx, profileId);
    if (!cook || (cook.blocked && on)) throw new ConvexError('העמוד לא נמצא');
    const existing = await row(ctx, user._id, cook._id);
    if (!on) {
      if (existing) {
        await ctx.db.delete('favoriteUsers', existing._id);
        await countHeart(ctx, cook._id, -1);
      }
      return null;
    }
    if (existing) return null;
    if (cook._id === user._id) throw new ConvexError('אי אפשר לסמן את עצמך');
    await limit(ctx, 'favorite', user._id);
    const count = (await ctx.db.query('favoriteUsers').withIndex('by_userId_and_cook', (q) => q.eq('userId', user._id)).take(MAX_COOKS)).length;
    if (count >= MAX_COOKS) throw new ConvexError(`אפשר לסמן עד ${MAX_COOKS} בשלנים`);
    await ctx.db.insert('favoriteUsers', { userId: user._id, cook: cook._id });
    await countHeart(ctx, cook._id, 1);
    return null;
  },
});

const cookView = v.object({ profileId: v.string(), name: v.string(), recipeCount: v.number() });

// A user's favourite users, newest first; blocked ones are left out
async function listCooks(ctx: QueryCtx, userId: Id<'users'>) {
  const rows = await ctx.db.query('favoriteUsers').withIndex('by_userId_and_cook', (q) => q.eq('userId', userId)).take(MAX_COOKS);
  rows.sort((a, b) => b._creationTime - a._creationTime);
  const cooks = await Promise.all(rows.map((r) => ctx.db.get('users', r.cook)));
  return cooks
    .filter((c): c is Doc<'users'> => !!c && !c.blocked)
    .map((c) => ({ profileId: c.profileId, name: c.name, recipeCount: recipeCount(c) }));
}

export const mine = query({
  args: {},
  returns: v.array(cookView),
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    return user ? await listCooks(ctx, user._id) : [];
  },
});

// On a user's page, for anyone with its link, if the user shows their favourites
export const of = query({
  args: { profileId: v.string() },
  returns: v.array(cookView),
  handler: async (ctx, { profileId }) => {
    const owner = await byProfileId(ctx, profileId);
    const viewer = await currentUser(ctx);
    if (!owner || !owner.favoritesPublic || (owner.blocked && !viewer?.admin)) return [];
    return await listCooks(ctx, owner._id);
  },
});

// A deleted user: their hearts on others, and others' hearts on them
export async function dropCooks(ctx: MutationCtx, userId: Id<'users'>) {
  for await (const r of ctx.db.query('favoriteUsers').withIndex('by_userId_and_cook', (q) => q.eq('userId', userId))) {
    await ctx.db.delete('favoriteUsers', r._id);
    await countHeart(ctx, r.cook, -1);
  }
  for await (const r of ctx.db.query('favoriteUsers').withIndex('by_cook', (q) => q.eq('cook', userId))) {
    await ctx.db.delete('favoriteUsers', r._id);
  }
}

// Count every user's hearts again (npx convex run cooks:recount)
export const recount = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const counts = new Map<Id<'users'>, number>();
    for await (const r of ctx.db.query('favoriteUsers')) counts.set(r.cook, (counts.get(r.cook) ?? 0) + 1);
    for await (const u of ctx.db.query('users')) {
      const n = counts.get(u._id) ?? 0;
      if ((u.hearts ?? 0) !== n) await ctx.db.patch('users', u._id, { hearts: n });
    }
    return null;
  },
});
