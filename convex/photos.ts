// Recipe photos come in only through here: the size and the kind of file are checked before anything is
// stored, so nobody can fill the storage with large or non-photo files. (No upload URLs: a file sent to one
// is stored whatever its size.)
import { ConvexError, v } from 'convex/values';
import { action } from './_generated/server';
import { internal } from './_generated/api';
import { MAX_PHOTO_BYTES, photoType } from './photo';

export const upload = action({
  args: { bytes: v.bytes() },
  returns: v.id('_storage'),
  handler: async (ctx, { bytes }) => {
    if (bytes.byteLength > MAX_PHOTO_BYTES) throw new ConvexError('התמונה גדולה מדי');
    const type = photoType(new Uint8Array(bytes));
    if (!type) throw new ConvexError('הקובץ אינו תמונה (JPEG, PNG או WebP)');
    await ctx.runMutation(internal.recipes.allowUpload, {}); // signed in, and within the upload limits
    return await ctx.storage.store(new Blob([bytes], { type }));
  },
});
