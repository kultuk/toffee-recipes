import { internalAction } from './_generated/server';
import { env } from './_generated/server';
import { v } from 'convex/values';

// Run the site's deploy workflow, so the main page shows the approved recipes.
// Without GITHUB_TOKEN (e.g. in development) it only logs.
export const run = internalAction({
  args: {},
  returns: v.null(),
  handler: async () => {
    const repo = env.GITHUB_REPO ?? 'kultuk/toffee-recipes';
    if (!env.GITHUB_TOKEN) {
      console.log(`No GITHUB_TOKEN: skipping the rebuild of ${repo}`);
      return null;
    }
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/deploy.yml/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({ ref: 'main' }),
    });
    if (!res.ok) throw new Error(`GitHub refused the rebuild: ${res.status} ${await res.text()}`);
    return null;
  },
});
