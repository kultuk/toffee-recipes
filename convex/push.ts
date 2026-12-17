// Push notifications: the devices that agreed to get them, and what is sent where.
// A device subscribes for the signed-in user; it gets that user's notifications, and an admin's device also
// gets the owner's (recipes waiting for approval, reports, space requests). Sending is in pushSend.ts (Node).
import { ConvexError, v } from 'convex/values';
import { env, internalMutation, internalQuery, mutation, query, type MutationCtx } from './_generated/server';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { currentUser } from './users';

const MAX_DEVICES = 10; // per user; the oldest goes first

// The public half of the VAPID key pair, which the browser needs to subscribe. Null where it isn't set.
export const publicKey = query({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async () => env.VAPID_PUBLIC_KEY ?? null,
});

// Whether this device's subscription is saved for the signed-in user
export const has = query({
  args: { endpoint: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { endpoint }) => {
    const user = await currentUser(ctx);
    if (!user) return false;
    const sub = await ctx.db.query('pushSubscriptions').withIndex('by_endpoint', (q) => q.eq('endpoint', endpoint)).unique();
    return sub?.userId === user._id;
  },
});

export const subscribe = mutation({
  args: { endpoint: v.string(), p256dh: v.string(), auth: v.string() },
  returns: v.null(),
  handler: async (ctx, { endpoint, p256dh, auth }) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError('צריך להתחבר');
    if (!/^https:\/\/\S+$/.test(endpoint) || endpoint.length > 1000 || p256dh.length > 200 || auth.length > 100) {
      throw new ConvexError('המכשיר לא נתמך');
    }
    const old = await ctx.db.query('pushSubscriptions').withIndex('by_endpoint', (q) => q.eq('endpoint', endpoint)).unique();
    if (old) {
      // The same device, perhaps now signed in as someone else
      await ctx.db.patch('pushSubscriptions', old._id, { userId: user._id, p256dh, auth });
      return null;
    }
    await ctx.db.insert('pushSubscriptions', { userId: user._id, endpoint, p256dh, auth });
    const mine = await ctx.db.query('pushSubscriptions').withIndex('by_userId', (q) => q.eq('userId', user._id)).take(MAX_DEVICES + 5);
    for (const sub of mine.slice(0, Math.max(0, mine.length - MAX_DEVICES))) await ctx.db.delete('pushSubscriptions', sub._id);
    return null;
  },
});

// Stop notifications on a device. Knowing the endpoint is enough: only that device's browser has it,
// and signing out calls this after the login is gone.
export const unsubscribe = mutation({
  args: { endpoint: v.string() },
  returns: v.null(),
  handler: async (ctx, { endpoint }) => {
    const sub = await ctx.db.query('pushSubscriptions').withIndex('by_endpoint', (q) => q.eq('endpoint', endpoint)).unique();
    if (sub) await ctx.db.delete('pushSubscriptions', sub._id);
    return null;
  },
});

export interface Message {
  title: string;
  body: string;
  path: string; // under the site's base, e.g. "admin/"; the service worker makes it a full address
}

// Send to a user, or to every admin. `except` is whoever caused it: nobody is told of their own action.
export async function notify(ctx: MutationCtx, to: Id<'users'> | 'admins', message: Message, except?: Id<'users'>) {
  const userIds =
    to === 'admins'
      ? (await ctx.db.query('users').withIndex('by_admin', (q) => q.eq('admin', true)).take(20)).map((u) => u._id)
      : [to];
  const targets = userIds.filter((id) => id !== except);
  if (targets.length) await ctx.scheduler.runAfter(0, internal.pushSend.send, { userIds: targets, ...message });
}

// The devices of these users (not of blocked or deleted ones)
export const devices = internalQuery({
  args: { userIds: v.array(v.id('users')) },
  returns: v.array(v.object({ endpoint: v.string(), p256dh: v.string(), auth: v.string() })),
  handler: async (ctx, { userIds }) => {
    const out = [];
    for (const userId of userIds) {
      const user = await ctx.db.get('users', userId);
      if (!user || user.blocked) continue;
      const subs = await ctx.db.query('pushSubscriptions').withIndex('by_userId', (q) => q.eq('userId', userId)).take(MAX_DEVICES + 5);
      out.push(...subs.map(({ endpoint, p256dh, auth }) => ({ endpoint, p256dh, auth })));
    }
    return out;
  },
});

// Devices the push service says are gone (the app was removed, or permission was taken back)
export const drop = internalMutation({
  args: { endpoints: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { endpoints }) => {
    for (const endpoint of endpoints) {
      const sub = await ctx.db.query('pushSubscriptions').withIndex('by_endpoint', (q) => q.eq('endpoint', endpoint)).unique();
      if (sub) await ctx.db.delete('pushSubscriptions', sub._id);
    }
    return null;
  },
});

// A deleted or blocked user's devices
export async function dropDevices(ctx: MutationCtx, userId: Id<'users'>) {
  for await (const sub of ctx.db.query('pushSubscriptions').withIndex('by_userId', (q) => q.eq('userId', userId))) {
    await ctx.db.delete('pushSubscriptions', sub._id);
  }
}
