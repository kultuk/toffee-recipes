import { defineApp } from 'convex/server';
import { v } from 'convex/values';
import auth from '@convex-dev/auth/convex.config.js';
import authGoogle from '@convex-dev/auth/components/google/convex.config.js';
import rateLimiter from '@convex-dev/rate-limiter/convex.config.js';

const app = defineApp({
  env: {
    AUTH_GOOGLE_CLIENT_ID: v.string(),
    AUTH_GOOGLE_CLIENT_SECRET: v.string(),
    // Origins the Google sign-in may return to, comma-separated (the site's, and localhost in dev)
    SITE_ORIGINS: v.optional(v.string()),
    // Approving a recipe rebuilds the site: a GitHub token that may run the deploy workflow, and the repository
    GITHUB_TOKEN: v.optional(v.string()),
    GITHUB_REPO: v.optional(v.string()),
    // Push notifications (push.ts): the VAPID key pair (`npx web-push generate-vapid-keys`), and who sends them
    // (an https address or mailto:; the site's address when unset)
    VAPID_PUBLIC_KEY: v.optional(v.string()),
    VAPID_PRIVATE_KEY: v.optional(v.string()),
    VAPID_SUBJECT: v.optional(v.string()),
  },
});
app.use(auth);
app.use(authGoogle, {
  httpPrefix: '/oauth/google',
  env: { CLIENT_ID: app.env.AUTH_GOOGLE_CLIENT_ID, CLIENT_SECRET: app.env.AUTH_GOOGLE_CLIENT_SECRET },
});
app.use(rateLimiter);
export default app;
