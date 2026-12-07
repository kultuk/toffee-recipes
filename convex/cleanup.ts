// Uploaded photos that no recipe uses: the editor uploads a photo when it is chosen, so a recipe
// that is never saved leaves its photo behind. A daily job deletes such files once they are a day old.
import { v } from 'convex/values';
import { internalMutation } from './_generated/server';
import { internal } from './_generated/api';

const DAY = 24 * 60 * 60 * 1000;

export const unusedUploads = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.null(),
  handler: async (ctx, { cursor }) => {
    const cutoff = Date.now() - DAY;
    // Oldest first, a page at a time; stop at files from the last day
    const page = await ctx.db.system.query('_storage').paginate({ numItems: 200, cursor: cursor ?? null });
    for (const file of page.page) {
      if (file._creationTime > cutoff) return null;
      const used =
        (await ctx.db.query('recipes').withIndex('by_imageId', (q) => q.eq('imageId', file._id)).first()) ??
        (await ctx.db.query('recipes').withIndex('by_publishedImageId', (q) => q.eq('published.imageId', file._id)).first());
      if (!used) await ctx.storage.delete(file._id);
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.cleanup.unusedUploads, { cursor: page.continueCursor });
    return null;
  },
});
