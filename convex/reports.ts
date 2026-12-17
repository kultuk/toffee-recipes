// Readers report a recipe (spam, offensive, not a recipe); the owner sees reports on /admin/
import { ConvexError, v } from 'convex/values';
import { mutation } from './_generated/server';
import { bySlug } from './recipes';
import { allowed } from './limits';
import { notify } from './push';

export const report = mutation({
  args: { slug: v.string(), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, { slug, reason }) => {
    const text = reason.trim();
    if (!text) throw new ConvexError('כתבו מה הבעיה');
    if (text.length > 500) throw new ConvexError('הטקסט ארוך מדי');
    const r = await bySlug(ctx, slug);
    if (!r || r.status === 'hidden') return null; // already gone; nothing to tell the reader
    // Over the limit, the report is dropped but the reader still sees "thanks":
    // the recipe already has enough reports for the owner to look at it
    if (!(await allowed(ctx, 'reportRecipe', r._id)) || !(await allowed(ctx, 'reportAny'))) return null;
    await ctx.db.insert('reports', { recipeId: r._id, reason: text });
    await notify(ctx, 'admins', { title: 'דיווח על מתכון', body: `${r.title}: ${text.slice(0, 120)}`, path: 'admin/' });
    return null;
  },
});
