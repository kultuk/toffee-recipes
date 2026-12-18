import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { MAX_TITLE, amount, status, step, variant, type Amount, type Step, type Variant } from './validators';
import { countRecipe, currentUser, quotaOf, recipeCount } from './users';
import { randomId } from './ids';
import { limit } from './limits';

// A site-wide limit: the same message for everyone when the site had enough for today
async function siteLimit(ctx: MutationCtx, name: 'siteNewRecipe' | 'siteUpload') {
  try { await limit(ctx, name); } catch { throw new ConvexError('האתר קיבל היום הרבה מתכונים ותמונות חדשים. נסו שוב מחר.'); }
}
import { isTag } from './tags';
import { MAX_PHOTO_BYTES } from './photo';
import { notify } from './push';
import { MAX_COOKS } from './cooks';

const MAX = { title: MAX_TITLE, tags: 8, steps: 60, add: 30, text: 300, image: MAX_PHOTO_BYTES, variants: 5, name: 30 };
// Photo formats only: an SVG or HTML file could carry a script, served from the backend's address
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const recipeView = v.object({
  slug: v.string(),
  title: v.string(),
  tags: v.array(v.string()),
  steps: v.array(step),
  variants: v.optional(v.array(variant)),
  baseName: v.optional(v.string()),
  imageUrl: v.union(v.string(), v.null()),
  status,
  updatedAt: v.number(),
  author: v.object({ name: v.string(), profileId: v.string() }),
  isMine: v.boolean(),
});
const cardView = v.object({
  slug: v.string(),
  title: v.string(),
  tags: v.array(v.string()),
  imageUrl: v.union(v.string(), v.null()),
  status,
  updatedAt: v.number(),
  stepCount: v.number(),
  ingredientCount: v.number(),
  changed: v.boolean(), // on the main page, with edits waiting for approval
  note: v.union(v.string(), v.null()), // the owner didn't approve it (or its last changes), maybe with a reason
});

async function view(ctx: QueryCtx, r: Doc<'recipes'>, viewer: Id<'users'> | undefined) {
  const author = await ctx.db.get('users', r.authorId);
  return {
    slug: r.slug,
    title: r.title,
    tags: r.tags,
    steps: r.steps,
    variants: r.variants,
    baseName: r.baseName,
    imageUrl: r.imageId ? await ctx.storage.getUrl(r.imageId) : null,
    status: r.status,
    updatedAt: r.updatedAt,
    author: { name: author?.name ?? '', profileId: author?.profileId ?? '' },
    isMine: r.authorId === viewer,
  };
}

export async function card(ctx: QueryCtx, r: Doc<'recipes'>) {
  return {
    slug: r.slug,
    title: r.title,
    tags: r.tags,
    imageUrl: r.imageId ? await ctx.storage.getUrl(r.imageId) : null,
    status: r.status,
    updatedAt: r.updatedAt,
    stepCount: r.steps.length,
    ingredientCount: r.steps.reduce((n, s) => n + s.add.length, 0),
    changed: r.status === 'public' && !!r.changed,
    note: r.note ?? null,
  };
}

// Delete a stored photo unless one of the recipe's versions still uses it
export async function dropImage(ctx: MutationCtx, id: Id<'_storage'> | undefined, ...inUse: (Id<'_storage'> | undefined)[]) {
  if (id && !inUse.includes(id)) await ctx.storage.delete(id);
}

// A recipe, its photos and the reports about it
export async function deleteRecipe(ctx: MutationCtx, r: Doc<'recipes'>) {
  await dropImage(ctx, r.imageId);
  await dropImage(ctx, r.published?.imageId, r.imageId);
  for await (const report of ctx.db.query('reports').withIndex('by_recipeId', (q) => q.eq('recipeId', r._id))) {
    await ctx.db.delete('reports', report._id);
  }
  for await (const fav of ctx.db.query('favorites').withIndex('by_recipe', (q) => q.eq('recipe', r.slug))) {
    await ctx.db.delete('favorites', fav._id);
  }
  const count = await ctx.db.query('favoriteCounts').withIndex('by_recipe', (q) => q.eq('recipe', r.slug)).unique();
  if (count) await ctx.db.delete('favoriteCounts', count._id);
  await ctx.db.delete('recipes', r._id);
  await countRecipe(ctx, r.authorId, -1);
}

export const rebuildSoon = (ctx: MutationCtx) => ctx.scheduler.runAfter(0, internal.rebuild.run, {});

// Onto the main page as it is now: the owner's approval, and every save of the owner's own recipes
export async function publishNow(ctx: MutationCtx, r: Doc<'recipes'>) {
  await dropImage(ctx, r.published?.imageId, r.imageId);
  await ctx.db.patch('recipes', r._id, {
    status: 'public',
    changed: false,
    note: undefined,
    published: {
      title: r.title, tags: r.tags, steps: r.steps, variants: r.variants, baseName: r.baseName,
      imageId: r.imageId, at: r.published?.at ?? Date.now(),
    },
  });
  await rebuildSoon(ctx);
}

export const bySlug = (ctx: QueryCtx, slug: string) =>
  ctx.db.query('recipes').withIndex('by_slug', (q) => q.eq('slug', slug)).unique();

// A recipe by its link. Hidden recipes are shown only to their author and the owner.
// Whether this reader may see the recipe: hidden ones and blocked users' only for the author and the owner
export async function visible(ctx: QueryCtx, r: Doc<'recipes'>, user: Doc<'users'> | null) {
  if (r.authorId === user?._id || user?.admin) return true;
  return r.status !== 'hidden' && !(await ctx.db.get('users', r.authorId))?.blocked;
}

export const get = query({
  args: { slug: v.string() },
  returns: v.union(v.null(), recipeView),
  handler: async (ctx, { slug }) => {
    const r = await bySlug(ctx, slug);
    const user = await currentUser(ctx);
    if (!r || !(await visible(ctx, r, user))) return null;
    return await view(ctx, r, user?._id);
  },
});

// The signed-in user's recipes, newest change first
export const mine = query({
  args: {},
  returns: v.array(cardView),
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) return [];
    const rows = await ctx.db.query('recipes').withIndex('by_authorId', (q) => q.eq('authorId', user._id)).take(500);
    rows.sort((a, b) => b.updatedAt - a.updatedAt);
    return await Promise.all(rows.map((r) => card(ctx, r)));
  },
});

// For the main page's tag view, beside the main page's own recipes: the signed-in user's recipes, and
// other users' recipes that the user favourites (and may still see). Nothing else of other users.
// Live versions, newest change first.
export const personal = query({
  args: {},
  returns: v.array(v.object({
    slug: v.string(),
    title: v.string(),
    tags: v.array(v.string()),
    imageUrl: v.union(v.string(), v.null()),
    stepCount: v.number(),
    ingredientCount: v.number(),
    author: v.string(),
    mine: v.boolean(),
    cook: v.boolean(), // by a user the reader has a heart on (and not among their favourites)
    ingredients: v.array(amount), // for the main page's search
  })),
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) return [];
    const own = await ctx.db.query('recipes').withIndex('by_authorId', (q) => q.eq('authorId', user._id)).take(500);
    const favs = await ctx.db.query('favorites').withIndex('by_user_recipe', (q) => q.eq('userId', user._id)).take(500);
    const favourited: Doc<'recipes'>[] = [];
    for (const f of favs) {
      const r = await bySlug(ctx, f.recipe); // null for the site owner's recipes, which the page has
      if (r && r.authorId !== user._id && (await visible(ctx, r, user))) favourited.push(r);
    }
    const seen = new Set([...own, ...favourited].map((r) => r._id));
    const byCooks: Doc<'recipes'>[] = [];
    const cooks = await ctx.db.query('favoriteUsers').withIndex('by_userId_and_cook', (q) => q.eq('userId', user._id)).take(MAX_COOKS);
    for (const { cook } of cooks) {
      if ((await ctx.db.get('users', cook))?.blocked) continue;
      const theirs = await ctx.db.query('recipes').withIndex('by_authorId', (q) => q.eq('authorId', cook)).take(100);
      byCooks.push(...theirs.filter((r) => r.status !== 'hidden' && !seen.has(r._id)));
      if (byCooks.length >= 1000) break;
    }
    const fromCook = new Set(byCooks.map((r) => r._id));
    const rows = [...own, ...favourited, ...byCooks].sort((a, b) => b.updatedAt - a.updatedAt);
    return await Promise.all(rows.map(async (r) => {
      const c = await card(ctx, r);
      const author = r.authorId === user._id ? user : await ctx.db.get('users', r.authorId);
      return {
        slug: r.slug, title: c.title, tags: c.tags, imageUrl: c.imageUrl, stepCount: c.stepCount,
        ingredientCount: c.ingredientCount, author: author?.name ?? '', mine: r.authorId === user._id,
        cook: fromCook.has(r._id),
        ingredients: [...r.steps.flatMap((s) => s.add), ...variantIngredients(r.variants ?? [])],
      };
    }));
  },
});

// A profile page: the user's name and recipes that are not hidden
export const profile = query({
  args: { profileId: v.string() },
  returns: v.union(v.null(), v.object({ name: v.string(), hearts: v.number(), recipes: v.array(cardView) })),
  handler: async (ctx, { profileId }) => {
    const user = await ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', profileId)).unique();
    if (!user || (user.blocked && !(await currentUser(ctx))?.admin)) return null;
    const rows = await ctx.db.query('recipes').withIndex('by_authorId', (q) => q.eq('authorId', user._id)).take(500);
    const shown = rows.filter((r) => r.status !== 'hidden').sort((a, b) => b.updatedAt - a.updatedAt);
    return { name: user.name, hearts: user.hearts ?? 0, recipes: await Promise.all(shown.map((r) => card(ctx, r))) };
  },
});

function clean(s: string, max: number, what: string): string {
  const t = s.trim();
  if (!t) throw new ConvexError(`${what} ריק`);
  if (t.length > max) throw new ConvexError(`${what} ארוך מדי (עד ${max} תווים)`);
  return t;
}

// Tags come only from the site's list (convex/tags.ts)
function cleanTags(tags: string[]): string[] {
  const unique = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
  if (unique.length > MAX.tags) throw new ConvexError(`אפשר עד ${MAX.tags} תגיות`);
  if (!unique.every(isTag)) throw new ConvexError('תגית לא מוכרת');
  return unique;
}

function cleanAmount(a: Amount): Amount {
  if (typeof a === 'string') return clean(a, MAX.text, 'טקסט');
  const nums = [a.qty].flat();
  if (!nums.length || nums.length > 2 || nums.some((n) => !Number.isFinite(n) || n <= 0 || n > 100000))
    throw new ConvexError('כמות לא תקינה');
  if (!a.many.includes('{n}')) throw new ConvexError('בטקסט של כמות חסר {n}');
  for (const text of [a.many, a.one, a.half, a.quarter]) if (text !== undefined) clean(text, MAX.text, 'טקסט');
  const fixed = Object.entries(a.at ?? {});
  if (fixed.length > 10 || fixed.some(([factor]) => !/^\d+(\.\d+)?$/.test(factor) || factor.length > 6))
    throw new ConvexError('כמות לא תקינה');
  for (const [, text] of fixed) clean(text, MAX.text, 'טקסט');
  if (a.vegan) cleanAmount(a.vegan);
  return a;
}

function cleanSteps(steps: Step[]): Step[] {
  if (!steps.length) throw new ConvexError('אין שלבים');
  if (steps.length > MAX.steps) throw new ConvexError('יותר מדי שלבים');
  return steps.map((s) => {
    if (s.add.length > MAX.add) throw new ConvexError('יותר מדי מצרכים בשלב');
    return { do: cleanAmount(s.do), add: s.add.map(cleanAmount) };
  });
}

// Every ingredient a variant uses, for the search (as in src/lib/variants.ts)
const variantIngredients = (variants: Variant[]) =>
  variants.flatMap((v) => v.steps.flatMap((c) => [...(c.swap ?? []).flatMap((x) => (x.to ? [x.to] : [])), ...(c.extra ?? [])]));

// Variants follow the steps one to one; a swap names one of its step's ingredients
function cleanVariants(variants: Variant[], steps: Step[]): Variant[] {
  if (variants.length > MAX.variants) throw new ConvexError(`אפשר עד ${MAX.variants} גרסאות`);
  const names = new Set<string>();
  return variants.map((v) => {
    const name = clean(v.name, MAX.name, 'שם הגרסה');
    if (names.has(name)) throw new ConvexError('יש שתי גרסאות באותו שם');
    names.add(name);
    if (v.steps.length !== steps.length) throw new ConvexError('הגרסה לא מתאימה לשלבים של המתכון');
    const title = v.title?.trim() ? clean(v.title, MAX.title, 'שם המתכון בגרסה') : undefined;
    return {
      name,
      ...(title && { title }),
      steps: v.steps.map((c, k) => {
        const seen = new Set<number>();
        for (const x of c.swap ?? []) {
          if (!Number.isInteger(x.i) || x.i < 0 || x.i >= steps[k].add.length || seen.has(x.i)) throw new ConvexError('הגרסה לא מתאימה לשלבים של המתכון');
          seen.add(x.i);
        }
        if ((c.extra?.length ?? 0) > MAX.add) throw new ConvexError('יותר מדי מצרכים בשלב');
        return {
          ...(c.do !== undefined && { do: cleanAmount(c.do) }),
          ...(c.swap?.length && { swap: c.swap.map((x) => ({ i: x.i, to: x.to === null ? null : cleanAmount(x.to) })) }),
          ...(c.extra?.length && { extra: c.extra.map(cleanAmount) }),
        };
      }),
    };
  });
}

// Before a photo is stored (photos.upload): a signed-in user, within the upload limits
export const allowUpload = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError('צריך להתחבר');
    await limit(ctx, 'upload', user._id);
    if (!user.admin) await siteLimit(ctx, 'siteUpload');
    return null;
  },
});

// Create a recipe (no slug) or update one of the user's own. New recipes are live by link at once.
export const save = mutation({
  args: {
    slug: v.optional(v.string()),
    title: v.string(),
    tags: v.array(v.string()),
    steps: v.array(v.object({ do: amount, add: v.array(amount) })),
    // Left out by pages from before variants: the stored ones stay while they still fit the steps
    variants: v.optional(v.array(variant)),
    baseName: v.optional(v.string()),
    // A new photo, null to remove the photo, or left out to keep it
    imageId: v.optional(v.union(v.id('_storage'), v.null())),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError('צריך להתחבר');
    await limit(ctx, 'saveRecipe', user._id);
    if (!args.slug) {
      if (recipeCount(user) >= quotaOf(user))
        throw new ConvexError(`יש לך כבר ${quotaOf(user)} מתכונים, כל המקום שלך. אפשר לבקש עוד מקום בעמוד "המתכונים שלי".`);
      await limit(ctx, 'newRecipe', user._id);
      if (!user.admin) await siteLimit(ctx, 'siteNewRecipe');
    }
    const fields = {
      title: clean(args.title, MAX.title, 'שם המתכון'),
      tags: cleanTags(args.tags),
      steps: cleanSteps(args.steps),
      updatedAt: Date.now(),
    };
    const r = args.slug ? await bySlug(ctx, args.slug) : null;
    if (args.slug && (!r || r.authorId !== user._id)) throw new ConvexError('המתכון לא נמצא');
    let variants: Variant[] | undefined;
    if (args.variants !== undefined) variants = cleanVariants(args.variants, fields.steps);
    else if (r?.variants) try { variants = cleanVariants(r.variants, fields.steps); } catch { /* no longer fits */ }
    const baseName = args.baseName?.trim() ? clean(args.baseName, MAX.name, 'שם המתכון הבסיסי')
      : args.variants === undefined ? r?.baseName : undefined;
    Object.assign(fields, { variants: variants?.length ? variants : undefined, baseName: variants?.length ? baseName : undefined });
    if (args.imageId) {
      const file = await ctx.db.system.get('_storage', args.imageId);
      if (!file || !IMAGE_TYPES.includes(file.contentType ?? '') || file.size > MAX.image) throw new ConvexError('תמונה לא תקינה');
      // A photo belongs to one recipe: deleting that recipe deletes it, so another can't borrow it
      const users = [
        ...(await ctx.db.query('recipes').withIndex('by_imageId', (q) => q.eq('imageId', args.imageId!)).take(2)),
        ...(await ctx.db.query('recipes').withIndex('by_publishedImageId', (q) => q.eq('published.imageId', args.imageId!)).take(2)),
      ];
      if (users.some((u) => u._id !== r?._id)) throw new ConvexError('תמונה לא תקינה');
    }

    if (!r) {
      const slug = randomId();
      const id = await ctx.db.insert('recipes', { ...fields, slug, authorId: user._id, status: 'link', imageId: args.imageId ?? undefined });
      await countRecipe(ctx, user._id, 1);
      if (user.admin) await publishNow(ctx, (await ctx.db.get('recipes', id))!); // the owner's recipes need no approval
      return slug;
    }
    // The main page keeps the approved version (and its photo) until the owner approves the change
    if (args.imageId !== undefined) await dropImage(ctx, r.imageId, args.imageId ?? undefined, r.published?.imageId);
    await ctx.db.patch('recipes', r._id, {
      ...fields,
      ...(args.imageId !== undefined && { imageId: args.imageId ?? undefined }),
      ...(r.status === 'public' && { changed: true, note: undefined }), // a new change to approve
    });
    if (user.admin && r.status !== 'hidden') await publishNow(ctx, (await ctx.db.get('recipes', r._id))!);
    else if (r.status === 'public' && !r.changed) {
      await notify(ctx, 'admins', { title: 'שינוי במתכון מחכה לאישור', body: `${fields.title} · ${user.name}`, path: 'admin/' }, user._id);
    }
    return r.slug;
  },
});

export const remove = mutation({
  args: { slug: v.string() },
  returns: v.null(),
  handler: async (ctx, { slug }) => {
    const user = await currentUser(ctx);
    const r = await bySlug(ctx, slug);
    if (!user || !r || r.authorId !== user._id) throw new ConvexError('המתכון לא נמצא');
    await deleteRecipe(ctx, r);
    if (r.status === 'public') await rebuildSoon(ctx); // take it off the main page
    return null;
  },
});

// Ask the owner to put the recipe on the main page, or take the request back
export const suggest = mutation({
  args: { slug: v.string(), on: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { slug, on }) => {
    const user = await currentUser(ctx);
    const r = await bySlug(ctx, slug);
    if (!user || !r || r.authorId !== user._id) throw new ConvexError('המתכון לא נמצא');
    if (on) await limit(ctx, 'suggest', user._id);
    if (on && r.status === 'link' && user.admin) await publishNow(ctx, r);
    else if (on && r.status === 'link') {
      await ctx.db.patch('recipes', r._id, { status: 'waiting', note: undefined });
      await notify(ctx, 'admins', { title: 'מתכון חדש מחכה לאישור', body: `${r.title} · ${user.name}`, path: 'admin/' }, user._id);
    } else if (!on && r.status === 'waiting') await ctx.db.patch('recipes', r._id, { status: 'link' });
    else throw new ConvexError('אי אפשר לשנות את המצב של המתכון הזה');
    return null;
  },
});

// The approved recipes, as approved, for building the main page and their pages
export const published = query({
  args: {},
  returns: v.array(v.object({
    slug: v.string(),
    title: v.string(),
    tags: v.array(v.string()),
    steps: v.array(step),
    variants: v.optional(v.array(variant)),
    baseName: v.optional(v.string()),
    imageUrl: v.union(v.string(), v.null()),
    at: v.number(),
    author: v.object({ name: v.string(), profileId: v.string() }),
    byOwner: v.boolean(), // an admin's recipe: shown like the owner's own, without "מתכון של"
  })),
  handler: async (ctx) => {
    const rows = await ctx.db.query('recipes').withIndex('by_status', (q) => q.eq('status', 'public')).take(1000);
    return await Promise.all(rows.filter((r) => r.published).map(async (r) => {
      const p = r.published!;
      const author = await ctx.db.get('users', r.authorId);
      return {
        slug: r.slug,
        title: p.title,
        tags: p.tags,
        steps: p.steps,
        variants: p.variants,
        baseName: p.baseName,
        imageUrl: p.imageId ? await ctx.storage.getUrl(p.imageId) : null,
        at: p.at,
        author: { name: author?.name ?? '', profileId: author?.profileId ?? '' },
        byOwner: author?.admin === true,
      };
    }));
  },
});
