import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import { loadEnv } from 'vite';
import offline from './src/offline/integration.mjs';

// In GitHub Actions, derive the address from the repository name
const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
const isUserSite = repo?.toLowerCase() === `${owner?.toLowerCase()}.github.io`;

// The Convex deployment for user recipes: CONVEX_URL from the build environment,
// or from .env.local (written by `npx convex dev`) when working locally
const convexUrl = process.env.CONVEX_URL ?? loadEnv('', process.cwd(), '').CONVEX_URL ?? '';

export default defineConfig({
  site: owner ? `https://${owner.toLowerCase()}.github.io` : undefined,
  base: repo && !isUserSite ? `/${repo}` : '/',
  integrations: [react(), offline()],
  vite: { define: { 'import.meta.env.PUBLIC_CONVEX_URL': JSON.stringify(convexUrl) } },
});
