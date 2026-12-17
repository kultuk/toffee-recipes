// After a build: write dist/sw.js (src/offline/sw.js with the list of files to save for offline use)
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Link-preview images are for other sites, not for reading offline
const SKIP = [/^og\//, /^sw\.js$/];

async function files(dir, root = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await files(path, root)));
    else out.push(relative(root, path).split('\\').join('/'));
  }
  return out;
}

export default function offline() {
  let base = '/';
  // Names this build, in every page (<meta name="build">) and in the worker, so an open page can tell that a
  // newer build has taken over (src/layouts/Base.astro)
  const build = Date.now().toString(36);
  return {
    name: 'toffee-offline',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({ vite: { define: { 'import.meta.env.BUILD_ID': JSON.stringify(build) } } });
      },
      'astro:config:done': ({ config }) => { base = config.base.replace(/\/?$/, '/'); },
      'astro:build:done': async ({ dir }) => {
        const root = fileURLToPath(dir);
        const list = (await files(root)).filter((f) => !SKIP.some((re) => re.test(f))).sort();
        const template = await readFile(new URL('./sw.js', import.meta.url), 'utf8');
        const hash = createHash('sha256').update(template);
        for (const f of list) hash.update(f).update(await readFile(join(root, f)));
        const version = hash.digest('hex').slice(0, 12);
        const head = `const BASE = ${JSON.stringify(base)};\nconst BUILD = ${JSON.stringify(build)};\nconst VERSION = ${JSON.stringify(version)};\nconst FILES = ${JSON.stringify(list)};\n`;
        await writeFile(join(root, 'sw.js'), head + template);
      },
    },
  };
}
