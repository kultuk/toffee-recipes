'use node';
// Sends push notifications (see push.ts). Without VAPID keys (e.g. a deployment where they aren't set) it only logs.
import webpush from 'web-push';
import { v } from 'convex/values';
import { env, internalAction } from './_generated/server';
import { internal } from './_generated/api';

export const send = internalAction({
  args: { userIds: v.array(v.id('users')), title: v.string(), body: v.string(), path: v.string() },
  returns: v.null(),
  handler: async (ctx, { userIds, title, body, path }) => {
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
      console.log(`No VAPID keys: not sending "${title}"`);
      return null;
    }
    const devices = await ctx.runQuery(internal.push.devices, { userIds });
    if (!devices.length) return null;
    webpush.setVapidDetails(env.VAPID_SUBJECT ?? 'https://kultuk.github.io/toffee-recipes/', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
    const payload = JSON.stringify({ title, body, path });
    const gone: string[] = [];
    await Promise.all(devices.map(async ({ endpoint, p256dh, auth }) => {
      try {
        await webpush.sendNotification({ endpoint, keys: { p256dh, auth } }, payload, { TTL: 60 * 60 * 24 * 3, urgency: 'normal' });
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) gone.push(endpoint);
        else console.error(`Push to ${new URL(endpoint).host} failed: ${status ?? (e as Error).message}`);
      }
    }));
    if (gone.length) await ctx.runMutation(internal.push.drop, { endpoints: gone });
    return null;
  },
});
