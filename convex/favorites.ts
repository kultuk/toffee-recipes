// Favourite recipes: a heart on every recipe page, listed on the user's page (also for anyone with
// its link, if the user chose so).
// A favourite names a recipe by its page id: one of the site owner's (built from YAML, not in the
// database) or a user recipe's slug.
import { ConvexError, v } from 'convex/values';
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { currentUser } from './users';
import { bySlug, card, visible } from './recipes';
import { limit } from './limits';

const MAX_FAVORITES = 500;
const RECIPE_ID = /^[a-z0-9-]{1,80}$/;

// The number of users who favourite a recipe, up or down by one
export async function countFavorite(ctx: MutationCtx, recipe: string, by: 1 | -1) {
  const row = await ctx.db.query('favoriteCounts').withIndex('by_recipe', (q) => q.eq('recipe', recipe)).unique();
  const count = Math.max(0, (row?.count ?? 0) + by);
  if (row && count === 0) await ctx.db.delete('favoriteCounts', row._id);
  else if (row) await ctx.db.patch('favoriteCounts', row._id, { count });
  else if (count > 0) await ctx.db.insert('favoriteCounts', { recipe, count });
}

// Remove one favourite and its count
export async function dropFavorite(ctx: MutationCtx, fav: Doc<'favorites'>) {
  await ctx.db.delete('favorites', fav._id);
  await countFavorite(ctx, fav.recipe, -1);
}

const MAX_COUNTS = 500;

// How many users favourite each of these recipes (private favourites too); recipes nobody favourites are left out
export const counts = query({
  args: { recipes: v.array(v.string()) },
  returns: v.record(v.string(), v.number()),
  handler: async (ctx, { recipes }) => {
    if (recipes.length > MAX_COUNTS) throw new ConvexError('יותר מדי מתכונים');
    const result: Record<string, number> = {};
    for (const recipe of new Set(recipes)) {
      if (!RECIPE_ID.test(recipe)) continue;
      const row = await ctx.db.query('favoriteCounts').withIndex('by_recipe', (q) => q.eq('recipe', recipe)).unique();
      if (row && row.count > 0) result[recipe] = row.count;
    }
    return result;
  },
});

// Count every recipe's favourites again (npx convex run favorites:recount)
export const recount = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    for await (const row of ctx.db.query('favoriteCounts')) await ctx.db.delete('favoriteCounts', row._id);
    const counts = new Map<string, number>();
    for await (const f of ctx.db.query('favorites')) counts.set(f.recipe, (counts.get(f.recipe) ?? 0) + 1);
    for (const [recipe, count] of counts) await ctx.db.insert('favoriteCounts', { recipe, count });
    return null;
  },
});

export const has = query({
  args: { recipe: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { recipe }) => {
    const user = await currentUser(ctx);
    if (!user) return false;
    return !!(await ctx.db.query('favorites').withIndex('by_user_recipe', (q) => q.eq('userId', user._id).eq('recipe', recipe)).unique());
  },
});

export const set = mutation({
  args: { recipe: v.string(), on: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { recipe, on }) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError('צריך להתחבר');
    const existing = await ctx.db.query('favorites').withIndex('by_user_recipe', (q) => q.eq('userId', user._id).eq('recipe', recipe)).unique();
    if (!on) {
      if (existing) await dropFavorite(ctx, existing);
      return null;
    }
    if (existing) return null;
    if (!RECIPE_ID.test(recipe)) throw new ConvexError('המתכון לא נמצא');
    const r = await bySlug(ctx, recipe);
    if (r && !(await visible(ctx, r, user))) throw new ConvexError('המתכון לא נמצא');
    await limit(ctx, 'favorite', user._id);
    const count = (await ctx.db.query('favorites').withIndex('by_user_recipe', (q) => q.eq('userId', user._id)).take(MAX_FAVORITES)).length;
    if (count >= MAX_FAVORITES) throw new ConvexError(`אפשר לשמור עד ${MAX_FAVORITES} מתכונים מועדפים`);
    await ctx.db.insert('favorites', { userId: user._id, recipe });
    await countFavorite(ctx, recipe, 1);
    return null;
  },
});

const favoriteView = v.object({
  recipe: v.string(),
  card: v.union(v.null(), v.object({
    title: v.string(),
    tags: v.array(v.string()),
    imageUrl: v.union(v.string(), v.null()),
    stepCount: v.number(),
    ingredientCount: v.number(),
    author: v.string(),
  })),
});

// A user's favourites, newest first, as the viewer may see them. A user recipe comes with its card;
// the site owner's recipes come as ids only (the page knows them). Recipes the viewer may not see are left out.
async function listFavorites(ctx: QueryCtx, userId: Id<'users'>, viewer: Doc<'users'> | null) {
  const favs = await ctx.db.query('favorites').withIndex('by_user_recipe', (q) => q.eq('userId', userId)).take(MAX_FAVORITES);
  favs.sort((a, b) => b._creationTime - a._creationTime);
  const rows = await Promise.all(favs.map(async (f) => {
    const r = await bySlug(ctx, f.recipe);
    if (!r) return { recipe: f.recipe, card: null };
    if (!(await visible(ctx, r, viewer))) return undefined;
    const c = await card(ctx, r);
    const author = await ctx.db.get('users', r.authorId);
    return {
      recipe: f.recipe,
      card: { title: c.title, tags: c.tags, imageUrl: c.imageUrl, stepCount: c.stepCount, ingredientCount: c.ingredientCount, author: author?.name ?? '' },
    };
  }));
  return rows.filter((x) => x !== undefined);
}

// The signed-in user's favourites
export const mine = query({
  args: {},
  returns: v.array(favoriteView),
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    return user ? await listFavorites(ctx, user._id, user) : [];
  },
});

// A user's favourites on their page, for anyone with its link, if the user chose to show them
// (none for a blocked user, as their page)
export const of = query({
  args: { profileId: v.string() },
  returns: v.array(favoriteView),
  handler: async (ctx, { profileId }) => {
    const owner = await ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', profileId)).unique();
    const viewer = await currentUser(ctx);
    if (!owner || !owner.favoritesPublic || (owner.blocked && !viewer?.admin)) return [];
    return await listFavorites(ctx, owner._id, viewer);
  },
});
