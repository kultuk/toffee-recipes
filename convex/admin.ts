// The owner's functions: approve recipes for the main page, take them off, hide them
import { ConvexError, v } from 'convex/values';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import type { Doc } from './_generated/dataModel';
import { RECIPE_QUOTA_STEP, currentUser, deleteUserContent, quotaOf, recipeCount, signOutEverywhere } from './users';
import { siteLimitsReached } from './limits';
import { bySlug, dropImage, rebuildSoon } from './recipes';
import { notify } from './push';

async function requireAdmin(ctx: QueryCtx) {
  const user = await currentUser(ctx);
  if (!user?.admin) throw new ConvexError('רק למנהלי האתר');
  return user;
}

async function target(ctx: MutationCtx, slug: string) {
  await requireAdmin(ctx);
  const r = await bySlug(ctx, slug);
  if (!r) throw new ConvexError('המתכון לא נמצא');
  return r;
}

// Take the approved copy off the main page (the recipe itself stays)
async function unpublish(ctx: MutationCtx, r: Doc<'recipes'>, rebuild = true) {
  if (!r.published) return;
  await dropImage(ctx, r.published.imageId, r.imageId);
  if (rebuild) await rebuildSoon(ctx);
}

const item = v.object({
  slug: v.string(),
  title: v.string(),
  imageUrl: v.union(v.string(), v.null()),
  author: v.string(),
  updatedAt: v.number(),
  kind: v.union(v.literal('new'), v.literal('change'), v.literal('public'), v.literal('hidden')),
});

async function toItem(ctx: QueryCtx, r: Doc<'recipes'>) {
  const author = await ctx.db.get('users', r.authorId);
  return {
    slug: r.slug,
    title: r.title,
    imageUrl: r.imageId ? await ctx.storage.getUrl(r.imageId) : null,
    author: author?.name ?? '',
    updatedAt: r.updatedAt,
    kind: r.status === 'waiting' ? ('new' as const) : r.status === 'hidden' ? ('hidden' as const) : r.changed ? ('change' as const) : ('public' as const),
  };
}

// Waiting for approval (new, or changes to approved ones), on the main page, and hidden
const reportView = v.object({ id: v.id('reports'), reason: v.string(), at: v.number(), recipe: item });

export const overview = query({
  args: {},
  returns: v.object({ waiting: v.array(item), onMain: v.array(item), hidden: v.array(item), reports: v.array(reportView) }),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const byStatus = (s: Doc<'recipes'>['status']) =>
      ctx.db.query('recipes').withIndex('by_status', (q) => q.eq('status', s)).take(500);
    const [waiting, pub, hidden] = await Promise.all([byStatus('waiting'), byStatus('public'), byStatus('hidden')]);
    const all = async (rows: Doc<'recipes'>[]) => Promise.all(rows.sort((a, b) => b.updatedAt - a.updatedAt).map((r) => toItem(ctx, r)));
    const reports = [];
    for (const rep of await ctx.db.query('reports').order('desc').take(200)) {
      const r = await ctx.db.get('recipes', rep.recipeId);
      if (r) reports.push({ id: rep._id, reason: rep.reason, at: rep._creationTime, recipe: await toItem(ctx, r) });
    }
    return {
      reports,
      waiting: await all([...waiting, ...pub.filter((r) => r.changed)]),
      onMain: await all(pub),
      hidden: await all(hidden),
    };
  },
});

// Put the recipe on the main page, as the owner saw it: `seen` is its updatedAt when they opened it,
// so an author can't swap the content between the owner reading it and approving it
export const approve = mutation({
  args: { slug: v.string(), seen: v.number() },
  returns: v.null(),
  handler: async (ctx, { slug, seen }) => {
    const r = await target(ctx, slug);
    if (r.status !== 'waiting' && !(r.status === 'public' && r.changed)) throw new ConvexError('אין מה לאשר');
    if (r.updatedAt !== seen) throw new ConvexError('המתכון השתנה מאז שפתחת אותו. כדאי לפתוח אותו שוב לפני האישור.');
    await dropImage(ctx, r.published?.imageId, r.imageId);
    await ctx.db.patch('recipes', r._id, {
      status: 'public',
      changed: false,
      note: undefined,
      published: { title: r.title, tags: r.tags, steps: r.steps, imageId: r.imageId, at: r.published?.at ?? Date.now() },
    });
    await rebuildSoon(ctx);
    await notify(ctx, r.authorId, {
      title: r.status === 'waiting' ? 'המתכון שלך אושר לעמוד הראשי' : 'השינויים במתכון שלך אושרו',
      body: `${r.title}. הוא יופיע שם בעוד כמה דקות.`,
      path: `r/?id=${r.slug}`,
    }, (await requireAdmin(ctx))._id);
    return null;
  },
});

// Not approved: a new request goes back to "by link"; rejected changes leave the main page as it was
export const reject = mutation({
  args: { slug: v.string(), note: v.string() },
  returns: v.null(),
  handler: async (ctx, { slug, note }) => {
    const r = await target(ctx, slug);
    const why = note.trim().slice(0, 300); // may be empty: the author still sees it wasn't approved
    if (r.status === 'waiting') await ctx.db.patch('recipes', r._id, { status: 'link', note: why });
    else if (r.status === 'public' && r.changed) await ctx.db.patch('recipes', r._id, { changed: false, note: why });
    else throw new ConvexError('אין מה לדחות');
    await notify(ctx, r.authorId, {
      title: r.status === 'waiting' ? 'המתכון שלך לא אושר לעמוד הראשי' : 'השינויים במתכון שלך לא אושרו',
      body: why ? `${r.title}: ${why}` : r.title,
      path: 'u/',
    }, (await requireAdmin(ctx))._id);
    return null;
  },
});

// Off the main page, back to "by link"
export const takeOff = mutation({
  args: { slug: v.string() },
  returns: v.null(),
  handler: async (ctx, { slug }) => {
    const r = await target(ctx, slug);
    if (r.status !== 'public') throw new ConvexError('המתכון לא בעמוד הראשי');
    await unpublish(ctx, r);
    await ctx.db.patch('recipes', r._id, { status: 'link', published: undefined, changed: undefined });
    return null;
  },
});

// Hidden from everyone but its author (and off the main page); or shown again, by link
export const hide = mutation({
  args: { slug: v.string(), hidden: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { slug, hidden }) => {
    const r = await target(ctx, slug);
    if (hidden) {
      await unpublish(ctx, r);
      await ctx.db.patch('recipes', r._id, { status: 'hidden', published: undefined, changed: undefined });
    } else if (r.status === 'hidden') {
      await ctx.db.patch('recipes', r._id, { status: 'link' });
    }
    return null;
  },
});

// A report dealt with (or not a problem)
export const dismissReport = mutation({
  args: { id: v.id('reports') },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    if (await ctx.db.get('reports', id)) await ctx.db.delete('reports', id);
    return null;
  },
});

// Everyone who signed in, newest first
export const users = query({
  args: {},
  returns: v.array(v.object({
    profileId: v.string(),
    name: v.string(),
    email: v.union(v.string(), v.null()),
    joinedAt: v.number(),
    recipes: v.number(),
    recipeQuota: v.number(),
    spaceRequested: v.boolean(),
    admin: v.boolean(),
    blocked: v.boolean(),
  })),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query('users').order('desc').take(1000);
    return await Promise.all(rows.map(async (u) => ({
      profileId: u.profileId,
      name: u.name,
      email: u.email ?? null,
      joinedAt: u._creationTime,
      recipes: recipeCount(u),
      recipeQuota: quotaOf(u),
      spaceRequested: u.spaceRequestedAt !== undefined,
      admin: !!u.admin,
      blocked: !!u.blocked,
    })));
  },
});

// Block a user: signed out, can't sign in, recipes and page hidden, off the main page. Unblock brings them back by link.
export const block = mutation({
  args: { profileId: v.string(), blocked: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { profileId, blocked }) => {
    await requireAdmin(ctx);
    const user = await ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', profileId)).unique();
    if (!user) throw new ConvexError('המשתמש לא נמצא');
    if (user.admin) throw new ConvexError('אי אפשר לחסום מנהל');
    // A blocked user's request for more space goes too
    await ctx.db.patch('users', user._id, { blocked, ...(blocked && { spaceRequestedAt: undefined }) });
    if (!blocked) return null;
    await signOutEverywhere(ctx, user._id);
    let rebuild = false;
    for await (const r of ctx.db.query('recipes').withIndex('by_authorId', (q) => q.eq('authorId', user._id))) {
      if (r.status !== 'public' && r.status !== 'waiting') continue;
      rebuild ||= !!r.published;
      await unpublish(ctx, r, false);
      await ctx.db.patch('recipes', r._id, { status: 'link', published: undefined, changed: undefined });
    }
    if (rebuild) await rebuildSoon(ctx);
    return null;
  },
});

// Against someone who opened accounts to fill the site: delete all of a user's recipes, photos and
// favourites at once, and block them, so the same Google account can't come back. Unblocking later
// gives them an empty account.
export const deleteUserRecipes = mutation({
  args: { profileId: v.string() },
  returns: v.null(),
  handler: async (ctx, { profileId }) => {
    await requireAdmin(ctx);
    const user = await ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', profileId)).unique();
    if (!user) throw new ConvexError('המשתמש לא נמצא');
    if (user.admin) throw new ConvexError('אי אפשר למחוק מנהל');
    if (await deleteUserContent(ctx, user)) await rebuildSoon(ctx);
    await ctx.db.patch('users', user._id, { blocked: true, spaceRequestedAt: undefined });
    await signOutEverywhere(ctx, user._id);
    return null;
  },
});

// The site-wide daily limits that are used up now, for a notice on the managers' page
export const siteLimits = query({
  args: {},
  returns: v.array(v.object({ what: v.string(), rate: v.number(), retryAfter: v.number() })),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await siteLimitsReached(ctx);
  },
});

// Users who asked for room for more recipes, oldest request first
export const spaceRequests = query({
  args: {},
  returns: v.array(v.object({ profileId: v.string(), name: v.string(), recipes: v.number(), recipeQuota: v.number(), at: v.number() })),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query('users').withIndex('by_spaceRequestedAt', (q) => q.gt('spaceRequestedAt', 0)).take(200);
    return await Promise.all(rows.map(async (u) => ({
      profileId: u.profileId,
      name: u.name,
      recipes: recipeCount(u),
      recipeQuota: quotaOf(u),
      at: u.spaceRequestedAt!,
    })));
  },
});

// Approve (room for RECIPE_QUOTA_STEP more recipes) or turn down a request
export const answerSpaceRequest = mutation({
  args: { profileId: v.string(), approve: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { profileId, approve }) => {
    const admin = await requireAdmin(ctx);
    const user = await ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', profileId)).unique();
    if (!user || user.spaceRequestedAt === undefined) throw new ConvexError('אין בקשה');
    await ctx.db.patch('users', user._id, {
      spaceRequestedAt: undefined,
      ...(approve && { recipeQuota: quotaOf(user) + RECIPE_QUOTA_STEP }),
    });
    await notify(ctx, user._id, approve
      ? { title: 'קיבלת מקום למתכונים נוספים', body: `אפשר להוסיף עוד ${RECIPE_QUOTA_STEP} מתכונים.`, path: 'u/' }
      : { title: 'הבקשה למקום נוסף לא אושרה', body: 'אפשר לפנות למנהלי האתר.', path: 'u/' }, admin._id);
    return null;
  },
});

// How much the stored photos take
export const storage = query({
  args: {},
  returns: v.object({ files: v.number(), bytes: v.number() }),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    let files = 0, bytes = 0;
    for await (const f of ctx.db.system.query('_storage')) { files++; bytes += f.size; }
    return { files, bytes };
  },
});
