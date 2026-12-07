import { components, internal } from './_generated/api';
import { env } from './_generated/server';
import { setupConvexAuth } from '@convex-dev/auth/server';
import { setupGoogle } from '@convex-dev/auth/methods/google/server';

const auth = setupConvexAuth({ component: components.auth });
export const { signOut, refreshSession, isAuthenticated } = auth;

export const { startSignInWithGoogle, completeSignInWithGoogle } = setupGoogle(auth, {
  component: components.authGoogle,
  allowedRedirectOrigins: (env.SITE_ORIGINS ?? 'http://localhost:4321').split(','),
}).attachUserCallbacks({ createUser: internal.users.createUser, onSignIn: internal.users.onSignIn });
