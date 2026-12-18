import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { status, step, variant } from './validators';

export default defineSchema({
  users: defineTable({
    name: v.string(), // shown on the profile page and on recipes
    email: v.optional(v.string()), // kept so a move to another login provider can match accounts
    picture: v.optional(v.string()),
    profileId: v.string(), // random; the profile page is reachable only by link
    admin: v.optional(v.boolean()), // the site owner: approves recipes for the main page
    blocked: v.optional(v.boolean()), // blocked by the owner: can't sign in; their recipes and page are hidden
    recipeCount: v.optional(v.number()), // how many recipes the user has
    recipeQuota: v.optional(v.number()), // how many recipes the user may have (default RECIPE_QUOTA_START)
    spaceRequestedAt: v.optional(v.number()), // asked the owner for RECIPE_QUOTA_STEP more
    favoritesPublic: v.optional(v.boolean()), // show their favourites on their page to anyone with its link
    hearts: v.optional(v.number()), // how many users have a heart on them (cooks.ts)
  })
    .index('by_profileId', ['profileId'])
    .index('by_spaceRequestedAt', ['spaceRequestedAt'])
    .index('by_admin', ['admin']),

  recipes: defineTable({
    authorId: v.id('users'),
    slug: v.string(), // random; the recipe page address
    title: v.string(),
    tags: v.array(v.string()),
    steps: v.array(step),
    variants: v.optional(v.array(variant)),
    baseName: v.optional(v.string()), // the base recipe's name in the variant picker (default "רגיל")
    imageId: v.optional(v.id('_storage')),
    status, // link → waiting → public, or hidden by the owner
    updatedAt: v.number(),
    // The version on the main page, as the owner approved it. Edits after that wait for approval.
    published: v.optional(v.object({
      title: v.string(),
      tags: v.array(v.string()),
      steps: v.array(step),
      variants: v.optional(v.array(variant)),
      baseName: v.optional(v.string()),
      imageId: v.optional(v.id('_storage')),
      at: v.number(),
    })),
    changed: v.optional(v.boolean()), // edited since it was approved
    note: v.optional(v.string()), // the owner's reason when not approved
  })
    .index('by_slug', ['slug'])
    .index('by_authorId', ['authorId'])
    .index('by_status', ['status'])
    .index('by_imageId', ['imageId'])
    .index('by_publishedImageId', ['published.imageId']),

  // A user's favourite recipes: the site owner's (by their page id) or users' (by slug)
  favorites: defineTable({
    userId: v.id('users'),
    recipe: v.string(),
  })
    .index('by_user_recipe', ['userId', 'recipe'])
    .index('by_recipe', ['recipe']),

  // Favourite users: `userId` has a heart on `cook` (cooks.ts)
  favoriteUsers: defineTable({
    userId: v.id('users'),
    cook: v.id('users'),
  })
    .index('by_userId_and_cook', ['userId', 'cook'])
    .index('by_cook', ['cook']),

  // How many users have each recipe among their favourites (kept by favorites.set and account/recipe deletion),
  // so cards can show it without counting
  favoriteCounts: defineTable({
    recipe: v.string(),
    count: v.number(),
  }).index('by_recipe', ['recipe']),

  // Devices that agreed to get push notifications (push.ts), each for the user signed in when it agreed
  pushSubscriptions: defineTable({
    userId: v.id('users'),
    endpoint: v.string(), // the push service's address for this device
    p256dh: v.string(),
    auth: v.string(),
  })
    .index('by_endpoint', ['endpoint'])
    .index('by_userId', ['userId']),

  // Reports from readers about a recipe (abuse, spam). Who reported is not kept.
  reports: defineTable({
    recipeId: v.id('recipes'),
    reason: v.string(),
  }).index('by_recipeId', ['recipeId']),
});
