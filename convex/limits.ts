// How often a user (or anyone, for reports) may do things, against spam and abuse
import { DAY, HOUR, RateLimiter } from '@convex-dev/rate-limiter';
import { ConvexError } from 'convex/values';
import { components } from './_generated/api';
import type { MutationCtx, QueryCtx } from './_generated/server';

const config = {
  newRecipe: { kind: 'token bucket', rate: 20, period: DAY, capacity: 10 }, // per user
  saveRecipe: { kind: 'token bucket', rate: 120, period: HOUR, capacity: 60 }, // per user
  upload: { kind: 'token bucket', rate: 40, period: HOUR, capacity: 20 }, // per user
  suggest: { kind: 'token bucket', rate: 10, period: DAY, capacity: 5 }, // per user
  favorite: { kind: 'token bucket', rate: 120, period: HOUR, capacity: 60 }, // per user
  reportRecipe: { kind: 'fixed window', rate: 5, period: HOUR }, // per recipe
  reportAny: { kind: 'fixed window', rate: 100, period: HOUR }, // the whole site
  // The whole site, however many accounts someone opens: keeps the free plan's room safe
  siteNewUser: { kind: 'fixed window', rate: 20, period: DAY },
  siteNewRecipe: { kind: 'fixed window', rate: 100, period: DAY },
  siteUpload: { kind: 'fixed window', rate: 200, period: DAY },
} as const;
const limiter = new RateLimiter(components.rateLimiter, config);
type Name = keyof typeof config;

// Count one use; throws a message for the user when over the limit
export async function limit(ctx: MutationCtx, name: Name, key?: string) {
  const { ok, retryAfter } = await limiter.limit(ctx, name, key ? { key } : {});
  if (ok) return;
  const minutes = Math.max(1, Math.ceil(retryAfter / 60000));
  throw new ConvexError(
    minutes < 90 ? `יותר מדי פעולות. נסו שוב בעוד ${minutes} דקות.` : `יותר מדי פעולות. נסו שוב בעוד ${Math.ceil(minutes / 60)} שעות.`,
  );
}

// Count one use; false when over the limit (for callers that drop the action quietly)
export async function allowed(ctx: MutationCtx, name: Name, key?: string): Promise<boolean> {
  return (await limiter.limit(ctx, name, key ? { key } : {})).ok;
}

// The site-wide limits, for the managers' page: which are used up today, and when they start again
export const SITE_LIMITS = { siteNewUser: 'חשבונות חדשים', siteNewRecipe: 'מתכונים חדשים', siteUpload: 'העלאות תמונה' } as const;
export async function siteLimitsReached(ctx: QueryCtx) {
  const reached: { what: string; rate: number; retryAfter: number }[] = [];
  for (const [name, what] of Object.entries(SITE_LIMITS) as [keyof typeof SITE_LIMITS, string][]) {
    const { ok, retryAfter } = await limiter.check(ctx, name);
    if (!ok) reached.push({ what, rate: config[name].rate, retryAfter: retryAfter ?? 0 });
  }
  return reached;
}
