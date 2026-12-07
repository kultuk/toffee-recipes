import { defineConfig } from 'vitest/config';

// Backend tests (convex/*.test.ts) run in the edge runtime, like Convex functions
export default defineConfig({
  test: {
    environment: 'edge-runtime',
    include: ['convex/**/*.test.ts'],
    env: { CONVEX_CLOUD_URL: 'https://test.convex.cloud', CONVEX_SITE_URL: 'https://test.convex.site' },
    server: { deps: { inline: ['convex-test', '@convex-dev/auth'] } },
  },
});
