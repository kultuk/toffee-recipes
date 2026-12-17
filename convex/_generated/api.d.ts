/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as auth from "../auth.js";
import type * as cleanup from "../cleanup.js";
import type * as cooks from "../cooks.js";
import type * as crons from "../crons.js";
import type * as favorites from "../favorites.js";
import type * as ids from "../ids.js";
import type * as limits from "../limits.js";
import type * as photo from "../photo.js";
import type * as photos from "../photos.js";
import type * as push from "../push.js";
import type * as pushSend from "../pushSend.js";
import type * as rebuild from "../rebuild.js";
import type * as recipes from "../recipes.js";
import type * as reports from "../reports.js";
import type * as tags from "../tags.js";
import type * as users from "../users.js";
import type * as validators from "../validators.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  auth: typeof auth;
  cleanup: typeof cleanup;
  cooks: typeof cooks;
  crons: typeof crons;
  favorites: typeof favorites;
  ids: typeof ids;
  limits: typeof limits;
  photo: typeof photo;
  photos: typeof photos;
  push: typeof push;
  pushSend: typeof pushSend;
  rebuild: typeof rebuild;
  recipes: typeof recipes;
  reports: typeof reports;
  tags: typeof tags;
  users: typeof users;
  validators: typeof validators;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authGoogle: import("@convex-dev/auth/components/google/_generated/component.js").ComponentApi<"authGoogle">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
