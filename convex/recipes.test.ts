/// <reference types="vite/client" />
// The recipe life cycle: write, share by link, suggest, approve, edit, reject, hide, delete.
import { convexTest } from 'convex-test';
import { afterEach, describe, expect, test, vi } from 'vitest';
import authTest from '@convex-dev/auth/test';
import googleTest from '@convex-dev/auth/components/google/test';
import rateLimiterTest from '@convex-dev/rate-limiter/test';
import { api, components, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');

function setup() {
  const t = convexTest(schema, modules);
  authTest.registerCore(t);
  googleTest.registerGoogleOauth(t);
  rateLimiterTest.register(t);
  return t;
}
type T = ReturnType<typeof setup>;

// A user with a real session, as the Google sign-in would make
async function signedIn(t: T, name: string, admin = false) {
  const userId = await t.run((ctx) => ctx.db.insert('users', { name, profileId: `${name}-page`, admin }));
  const tokens = await t.run((ctx) =>
    ctx.runMutation(components.auth.public._internal_dangerous_signIn, {
      claims: { method: 'google', profile: {} },
      componentPath: 'authGoogle',
      userId,
      accessTokenTtlSeconds: 3600,
      refreshInactivityTimeoutSeconds: 86400,
      sessionMaxLifetimeSeconds: 86400,
    }),
  );
  return t.withIdentity(authTest.sessionIdentity(tokens));
}

// The owner approves the recipe as it is now (as if they had just opened it)
async function approve(t: T, owner: Awaited<ReturnType<typeof signedIn>>, slug: string) {
  const r = await t.run((ctx) => ctx.db.query('recipes').withIndex('by_slug', (q) => q.eq('slug', slug)).unique());
  await owner.mutation(api.admin.approve, { slug, seen: r!.updatedAt });
}

const recipe = (title = 'עוגה') => ({
  title,
  tags: ['מתוק', ' מתוק ', ''],
  steps: [
    { do: 'לערבב', add: [{ qty: 2, many: '{n} כוסות קמח' }, 'קורט מלח'] },
    { do: 'לאפות 30 דקות', add: [] },
  ],
});

const photo = (t: T) => t.run((ctx) => ctx.storage.store(new Blob(['jpeg'], { type: 'image/jpeg' })));
const photoExists = (t: T, id: Id<'_storage'>) => t.run(async (ctx) => (await ctx.db.system.get('_storage', id)) !== null);

describe('writing recipes', () => {
  test('needs sign-in', async () => {
    const t = setup();
    await expect(t.mutation(api.recipes.save, recipe())).rejects.toThrow('צריך להתחבר');
  });

  test('a new recipe is live by link, with clean tags', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const slug = await dana.mutation(api.recipes.save, recipe());
    expect(slug).toMatch(/^[a-z2-9]{12}$/);
    const r = await t.query(api.recipes.get, { slug });
    expect(r?.status).toBe('link');
    expect(r?.tags).toEqual(['מתוק']);
    expect(r?.author.name).toBe('dana');
    expect(r?.isMine).toBe(false); // not signed in
    expect((await dana.query(api.recipes.get, { slug }))?.isMine).toBe(true);
  });

  test("others can't edit or delete it", async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    const slug = await dana.mutation(api.recipes.save, recipe());
    await expect(eve.mutation(api.recipes.save, { ...recipe('של איב'), slug })).rejects.toThrow('המתכון לא נמצא');
    await expect(eve.mutation(api.recipes.remove, { slug })).rejects.toThrow('המתכון לא נמצא');
    await expect(eve.mutation(api.recipes.suggest, { slug, on: true })).rejects.toThrow('המתכון לא נמצא');
    expect((await t.query(api.recipes.get, { slug }))?.title).toBe('עוגה');
  });

  test('rejects bad input', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    await expect(dana.mutation(api.recipes.save, { ...recipe(), title: ' ' })).rejects.toThrow('שם המתכון ריק');
    await expect(dana.mutation(api.recipes.save, { ...recipe(), title: 'א'.repeat(46) })).rejects.toThrow('שם המתכון ארוך מדי (עד 45 תווים)');
    await dana.mutation(api.recipes.save, { ...recipe(), title: 'א'.repeat(45) }); // exactly at the limit
    await expect(dana.mutation(api.recipes.save, { ...recipe('x'.repeat(81)) })).rejects.toThrow('ארוך מדי');
    await expect(dana.mutation(api.recipes.save, { ...recipe(), steps: [] })).rejects.toThrow('אין שלבים');
    await expect(
      dana.mutation(api.recipes.save, { ...recipe(), steps: [{ do: 'x', add: [{ qty: 2, many: 'קמח' }] }] }),
    ).rejects.toThrow('חסר {n}');
    await expect(
      dana.mutation(api.recipes.save, { ...recipe(), steps: [{ do: 'x', add: [{ qty: -1, many: '{n} קמח' }] }] }),
    ).rejects.toThrow('כמות לא תקינה');
    const long = 'x'.repeat(301);
    for (const extra of [{ one: long }, { half: long }, { quarter: long }, { at: { '0.5': long } }]) {
      await expect(
        dana.mutation(api.recipes.save, { ...recipe(), steps: [{ do: 'x', add: [{ qty: 2, many: '{n} קמח', ...extra }] }] }),
      ).rejects.toThrow('ארוך מדי');
    }
    await expect(
      dana.mutation(api.recipes.save, { ...recipe(), steps: [{ do: 'x', add: [{ qty: 2, many: '{n} קמח', at: { abc: 'x' } }] }] }),
    ).rejects.toThrow('כמות לא תקינה');
  });
});

describe('the main page', () => {
  test('suggest, approve, and it is published as approved', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const slug = await dana.mutation(api.recipes.save, recipe());

    await expect(dana.mutation(api.admin.approve, { slug, seen: 0 })).rejects.toThrow('רק למנהלי האתר');
    await expect(owner.mutation(api.admin.approve, { slug, seen: 0 })).rejects.toThrow('אין מה לאשר');

    await dana.mutation(api.recipes.suggest, { slug, on: true });
    expect((await dana.query(api.recipes.mine))[0].status).toBe('waiting');
    await expect(dana.query(api.admin.overview)).rejects.toThrow('רק למנהלי האתר');
    const overview = await owner.query(api.admin.overview);
    expect(overview.waiting.map((i) => [i.slug, i.kind])).toEqual([[slug, 'new']]);

    await approve(t, owner, slug);
    const published = await t.query(api.recipes.published);
    expect(published.map((r) => [r.slug, r.title, r.author.name])).toEqual([[slug, 'עוגה', 'dana']]);
    expect((await dana.query(api.recipes.mine))[0].status).toBe('public');
  });

  test("the owner's own recipes go straight to the main page, edits too", async () => {
    const t = setup();
    const owner = await signedIn(t, 'owner', true);
    const slug = await owner.mutation(api.recipes.save, recipe());
    expect((await owner.query(api.recipes.mine))[0].status).toBe('public');
    expect((await t.query(api.recipes.published)).map((r) => r.title)).toEqual(['עוגה']);

    await owner.mutation(api.recipes.save, { ...recipe('עוגה טובה'), slug });
    const [mine] = await owner.query(api.recipes.mine);
    expect([mine.status, mine.changed]).toEqual(['public', false]);
    expect((await t.query(api.recipes.published)).map((r) => r.title)).toEqual(['עוגה טובה']);
    expect((await owner.query(api.admin.overview)).waiting).toEqual([]);

    await owner.mutation(api.admin.hide, { slug, hidden: true });
    await owner.mutation(api.recipes.save, { ...recipe('עוגה מוסתרת'), slug });
    expect((await owner.query(api.recipes.mine))[0].status).toBe('hidden');
  });

  test('variants are kept, checked against the steps, and published with the recipe', async () => {
    const t = setup();
    const owner = await signedIn(t, 'owner', true);
    const onion = { name: 'בצל', title: 'פשטידת בצל', steps: [{ swap: [{ i: 0, to: '4 בצלים' }, { i: 1, to: null }], extra: ['כפית סוכר'] }, {}] };
    const slug = await owner.mutation(api.recipes.save, { ...recipe(), variants: [onion], baseName: 'חציל' });
    const r = await owner.query(api.recipes.get, { slug });
    expect([r!.variants, r!.baseName]).toEqual([[onion], 'חציל']);
    expect((await t.query(api.recipes.published))[0].variants).toEqual([onion]);

    // An edit from a page without variants keeps them while they still fit
    await owner.mutation(api.recipes.save, { ...recipe('עוגה 2'), slug });
    expect((await owner.query(api.recipes.get, { slug }))!.variants).toEqual([onion]);
    await owner.mutation(api.recipes.save, { ...recipe('עוגה 3'), slug, steps: [recipe().steps[1]] });
    expect((await owner.query(api.recipes.get, { slug }))!.variants).toBeUndefined();

    const bad = (variants: unknown) => owner.mutation(api.recipes.save, { ...recipe(), variants: variants as never });
    await expect(bad([{ name: 'x', steps: [{}] }])).rejects.toThrow('הגרסה לא מתאימה');
    await expect(bad([{ name: 'x', steps: [{ swap: [{ i: 5, to: null }] }, {}] }])).rejects.toThrow('הגרסה לא מתאימה');
    await expect(bad([{ name: 'x', steps: [{}, {}] }, { name: 'x', steps: [{}, {}] }])).rejects.toThrow('שתי גרסאות');
    await expect(bad([{ name: ' ', steps: [{}, {}] }])).rejects.toThrow('שם הגרסה ריק');
  });

  test('the request can be taken back', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const slug = await dana.mutation(api.recipes.save, recipe());
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    await dana.mutation(api.recipes.suggest, { slug, on: false });
    expect((await dana.query(api.recipes.mine))[0].status).toBe('link');
  });

  test("an approval is for the version the owner opened, not one changed since", async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const slug = await dana.mutation(api.recipes.save, recipe());
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    const seen = (await owner.query(api.admin.overview, {})).waiting[0].updatedAt;
    vi.useFakeTimers({ now: Date.now() + 1000 });
    await dana.mutation(api.recipes.save, { ...recipe('משהו אחר'), slug });
    vi.useRealTimers();
    await expect(owner.mutation(api.admin.approve, { slug, seen })).rejects.toThrow('המתכון השתנה');
    expect((await t.query(api.recipes.get, { slug }))?.status).toBe('waiting');
  });

  test('edits wait for approval; the main page keeps the approved version', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const slug = await dana.mutation(api.recipes.save, recipe('ישן'));
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    await approve(t, owner, slug);

    await dana.mutation(api.recipes.save, { ...recipe('חדש'), slug });
    expect((await t.query(api.recipes.get, { slug }))?.title).toBe('חדש'); // the link shows the edit
    expect((await t.query(api.recipes.published))[0].title).toBe('ישן'); // the main page doesn't
    expect((await dana.query(api.recipes.mine))[0].changed).toBe(true);
    expect((await owner.query(api.admin.overview)).waiting.map((i) => i.kind)).toEqual(['change']);

    await approve(t, owner, slug);
    expect((await t.query(api.recipes.published))[0].title).toBe('חדש');
    expect((await dana.query(api.recipes.mine))[0].changed).toBe(false);
  });

  test('rejecting a request, or a change, with a reason', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const slug = await dana.mutation(api.recipes.save, recipe());
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    await owner.mutation(api.admin.reject, { slug, note: 'חסרה תמונה' });
    let mine = (await dana.query(api.recipes.mine))[0];
    expect([mine.status, mine.note]).toEqual(['link', 'חסרה תמונה']);

    await dana.mutation(api.recipes.suggest, { slug, on: true });
    expect((await dana.query(api.recipes.mine))[0].note).toBe(null); // a new request clears the old reason
    await approve(t, owner, slug);
    await dana.mutation(api.recipes.save, { ...recipe('שינוי'), slug });
    await owner.mutation(api.admin.reject, { slug, note: '' });
    mine = (await dana.query(api.recipes.mine))[0];
    expect([mine.status, mine.changed, mine.note]).toEqual(['public', false, '']); // rejected, without a reason
    expect((await t.query(api.recipes.published))[0].title).toBe('עוגה');
    await dana.mutation(api.recipes.save, { ...recipe('שינוי שני'), slug });
    mine = (await dana.query(api.recipes.mine))[0];
    expect([mine.changed, mine.note]).toEqual([true, null]); // a new change clears the old answer
  });

  test('taking a recipe off the main page', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const slug = await dana.mutation(api.recipes.save, recipe());
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    await approve(t, owner, slug);
    await owner.mutation(api.admin.takeOff, { slug });
    expect(await t.query(api.recipes.published)).toEqual([]);
    expect((await dana.query(api.recipes.mine))[0].status).toBe('link');
    // A hidden recipe stays hidden
    await owner.mutation(api.admin.hide, { slug, hidden: true });
    await expect(owner.mutation(api.admin.takeOff, { slug })).rejects.toThrow('המתכון לא בעמוד הראשי');
    expect((await dana.query(api.recipes.mine))[0].status).toBe('hidden');
  });
});

describe('hiding', () => {
  test('a hidden recipe is gone for others, still there for its author and the owner', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const slug = await dana.mutation(api.recipes.save, recipe());
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    await approve(t, owner, slug);
    await owner.mutation(api.admin.hide, { slug, hidden: true });

    expect(await t.query(api.recipes.get, { slug })).toBe(null);
    expect((await dana.query(api.recipes.get, { slug }))?.status).toBe('hidden');
    expect((await owner.query(api.recipes.get, { slug }))?.status).toBe('hidden');
    expect(await t.query(api.recipes.published)).toEqual([]);
    expect((await t.query(api.recipes.profile, { profileId: 'dana-page' }))?.recipes).toEqual([]);
    await expect(dana.mutation(api.recipes.suggest, { slug, on: true })).rejects.toThrow();

    await owner.mutation(api.admin.hide, { slug, hidden: false });
    expect((await t.query(api.recipes.get, { slug }))?.status).toBe('link');
  });
});

describe('photos', () => {
  test('the approved photo stays until a new version is approved', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const first = await photo(t);
    const slug = await dana.mutation(api.recipes.save, { ...recipe(), imageId: first });
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    await approve(t, owner, slug);

    const second = await photo(t);
    await dana.mutation(api.recipes.save, { ...recipe(), slug, imageId: second });
    expect(await photoExists(t, first)).toBe(true); // the main page still shows it

    await approve(t, owner, slug);
    expect(await photoExists(t, first)).toBe(false);
    expect(await photoExists(t, second)).toBe(true);
  });

  test('replacing or removing a photo of an unapproved recipe deletes the old file', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const first = await photo(t);
    const slug = await dana.mutation(api.recipes.save, { ...recipe(), imageId: first });
    await dana.mutation(api.recipes.save, { ...recipe(), slug }); // photo left out: kept
    expect(await photoExists(t, first)).toBe(true);
    await dana.mutation(api.recipes.save, { ...recipe(), slug, imageId: null });
    expect(await photoExists(t, first)).toBe(false);
  });

  test('deleting a recipe deletes both its photos', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const first = await photo(t);
    const slug = await dana.mutation(api.recipes.save, { ...recipe(), imageId: first });
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    await approve(t, owner, slug);
    const second = await photo(t);
    await dana.mutation(api.recipes.save, { ...recipe(), slug, imageId: second });
    await dana.mutation(api.recipes.remove, { slug });
    expect([await photoExists(t, first), await photoExists(t, second)]).toEqual([false, false]);
    expect(await t.query(api.recipes.published)).toEqual([]);
  });

  test("a photo can't be borrowed from another recipe", async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    const imageId = await photo(t);
    const slug = await dana.mutation(api.recipes.save, { ...recipe(), imageId });
    await expect(eve.mutation(api.recipes.save, { ...recipe('של איב'), imageId })).rejects.toThrow('תמונה לא תקינה');
    await dana.mutation(api.recipes.save, { ...recipe('עוגה חדשה'), slug, imageId }); // the same recipe may keep it
    expect(await photoExists(t, imageId)).toBe(true);
  });

  test('a file that is not a photo (text, SVG) is refused', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    for (const type of ['text/plain', 'image/svg+xml']) {
      const file = await t.run((ctx) => ctx.storage.store(new Blob(['<svg/>'], { type })));
      await expect(dana.mutation(api.recipes.save, { ...recipe(), imageId: file })).rejects.toThrow('תמונה לא תקינה');
    }
  });
});

describe('reports', () => {
  test('anyone can report; the owner sees and dismisses reports', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const slug = await dana.mutation(api.recipes.save, recipe());
    await expect(t.mutation(api.reports.report, { slug, reason: ' ' })).rejects.toThrow('כתבו מה הבעיה');
    await t.mutation(api.reports.report, { slug, reason: 'ספאם' });
    await t.mutation(api.reports.report, { slug: 'no-such-recipe', reason: 'x' }); // ignored quietly

    const { reports } = await owner.query(api.admin.overview);
    expect(reports.map((r) => [r.reason, r.recipe.slug])).toEqual([['ספאם', slug]]);
    await owner.mutation(api.admin.dismissReport, { id: reports[0].id });
    expect((await owner.query(api.admin.overview)).reports).toEqual([]);
  });

  test('past 5 reports an hour, more reports of a recipe are dropped without an error', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const slug = await dana.mutation(api.recipes.save, recipe());
    for (let i = 0; i < 7; i++) await t.mutation(api.reports.report, { slug, reason: `דיווח ${i}` });
    expect((await owner.query(api.admin.overview)).reports).toHaveLength(5);
  });

  test('deleting a recipe deletes its reports', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const slug = await dana.mutation(api.recipes.save, recipe());
    await t.mutation(api.reports.report, { slug, reason: 'ספאם' });
    await dana.mutation(api.recipes.remove, { slug });
    expect(await t.run((ctx) => ctx.db.query('reports').collect())).toEqual([]);
  });
});

describe('limits', () => {
  test('a user can create only so many recipes at once', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    await t.run(async (ctx) => {
      const user = (await ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', 'dana-page')).unique())!;
      await ctx.db.patch('users', user._id, { recipeQuota: 50 }); // room enough to reach the posting limit
    });
    for (let i = 0; i < 10; i++) await dana.mutation(api.recipes.save, recipe(`מתכון ${i}`));
    await expect(dana.mutation(api.recipes.save, recipe('עוד אחד'))).rejects.toThrow('יותר מדי פעולות');
    // other users are not affected
    const eve = await signedIn(t, 'eve');
    await eve.mutation(api.recipes.save, recipe());
  });
});

describe('photo uploads', () => {
  const jpeg = (size = 100) => { const b = new Uint8Array(size); b.set([0xff, 0xd8, 0xff]); return b.buffer; };

  test('a signed-in user uploads a real photo and uses it', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const imageId = await dana.action(api.photos.upload, { bytes: jpeg() });
    const file = await t.run((ctx) => ctx.db.system.get('_storage', imageId));
    expect(file?.contentType).toBe('image/jpeg');
    await dana.mutation(api.recipes.save, { ...recipe(), imageId });
  });

  test('too large, not a photo, or signed out: nothing is stored', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    await expect(dana.action(api.photos.upload, { bytes: jpeg(1.5 * 1024 * 1024 + 1) })).rejects.toThrow('גדולה מדי');
    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>').buffer;
    await expect(dana.action(api.photos.upload, { bytes: html })).rejects.toThrow('אינו תמונה');
    await expect(t.action(api.photos.upload, { bytes: jpeg() })).rejects.toThrow('צריך להתחבר');
    expect(await t.run((ctx) => ctx.db.system.query('_storage').collect())).toEqual([]);
  });

  test('uploads count against the per-user limit', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    for (let i = 0; i < 20; i++) await dana.action(api.photos.upload, { bytes: jpeg() });
    await expect(dana.action(api.photos.upload, { bytes: jpeg() })).rejects.toThrow('יותר מדי פעולות');
  });
});

describe('site-wide limits', () => {
  test('so many new recipes a day on the whole site, however many accounts', async () => {
    const t = setup();
    const owner = await signedIn(t, 'owner', true);
    for (let u = 0; u < 10; u++) {
      const user = await signedIn(t, `user${u}`);
      for (let i = 0; i < 10; i++) await user.mutation(api.recipes.save, recipe());
    }
    const late = await signedIn(t, 'late');
    await expect(late.mutation(api.recipes.save, recipe())).rejects.toThrow('נסו שוב מחר');
    // The managers see it, and aren't held by it
    expect(await owner.query(api.admin.siteLimits, {})).toMatchObject([{ what: 'מתכונים חדשים', rate: 100 }]);
    await owner.mutation(api.recipes.save, recipe());
  });

  test('so many new accounts a day', async () => {
    const t = setup();
    const profile = (i: number) => ({ name: 'google' as const, profile: { id: `g${i}`, emailVerified: false, name: `user ${i}` } });
    for (let i = 0; i < 20; i++) await t.mutation(internal.users.createUser, { method: profile(i) });
    await expect(t.mutation(internal.users.createUser, { method: profile(20) })).rejects.toThrow('נסו שוב מחר');
  });
});

describe('deleting an account', () => {
  test('removes the user, their recipes, photos and sessions', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const first = await photo(t);
    const slug = await dana.mutation(api.recipes.save, { ...recipe(), imageId: first });
    await dana.mutation(api.recipes.save, recipe('שני'));
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    await approve(t, owner, slug);

    await dana.mutation(api.users.deleteAccount, {});
    expect(await t.query(api.recipes.get, { slug })).toBe(null);
    expect(await t.query(api.recipes.published)).toEqual([]);
    expect(await t.query(api.recipes.profile, { profileId: 'dana-page' })).toBe(null);
    expect(await photoExists(t, first)).toBe(false);
    expect(await t.run((ctx) => ctx.db.query('recipes').collect())).toEqual([]);
    // the old session no longer signs anyone in
    expect(await dana.query(api.users.me)).toBe(null);
    // the owner is untouched
    expect((await owner.query(api.users.me))?.name).toBe('owner');
  });
});

describe('blocking users', () => {
  test('the owner sees all users', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    await dana.mutation(api.recipes.save, recipe());
    await expect(dana.query(api.admin.users)).rejects.toThrow('רק למנהלי האתר');
    const users = await owner.query(api.admin.users);
    expect(users.map((u) => [u.name, u.recipes, u.admin])).toEqual([['owner', 0, true], ['dana', 1, false]]);
  });

  test('a blocked user is signed out, hidden and off the main page; unblocking brings the recipes back by link', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    const slug = await dana.mutation(api.recipes.save, recipe());
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    await approve(t, owner, slug);

    await owner.mutation(api.admin.block, { profileId: 'dana-page', blocked: true });
    expect(await dana.query(api.users.me)).toBe(null);
    await expect(dana.mutation(api.recipes.save, recipe())).rejects.toThrow('צריך להתחבר');
    expect(await t.query(api.recipes.get, { slug })).toBe(null);
    expect(await t.query(api.recipes.profile, { profileId: 'dana-page' })).toBe(null);
    expect(await t.query(api.recipes.published)).toEqual([]);
    expect((await owner.query(api.recipes.get, { slug }))?.title).toBe('עוגה'); // the owner still sees it
    expect((await owner.query(api.admin.users)).find((u) => u.name === 'dana')?.blocked).toBe(true);

    await owner.mutation(api.admin.block, { profileId: 'dana-page', blocked: false });
    expect((await t.query(api.recipes.get, { slug }))?.status).toBe('link');
  });

  test("blocking drops the user's request for more space", async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const owner = await signedIn(t, 'owner', true);
    await addRecipes(t, 'dana-page', 50);
    await dana.mutation(api.users.requestSpace, {});
    await owner.mutation(api.admin.block, { profileId: 'dana-page', blocked: true });
    expect(await owner.query(api.admin.spaceRequests, {})).toEqual([]);
  });

  test('the owner can delete all of a user\'s recipes at once; the user stays blocked', async () => {
    const t = setup();
    const owner = await signedIn(t, 'owner', true);
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    const slug = await dana.mutation(api.recipes.save, recipe());
    await dana.mutation(api.recipes.save, recipe('עוד'));
    await eve.mutation(api.favorites.set, { recipe: slug, on: true });
    await expect(dana.mutation(api.admin.deleteUserRecipes, { profileId: 'eve-page' })).rejects.toThrow('רק למנהלי האתר');
    await owner.mutation(api.admin.deleteUserRecipes, { profileId: 'dana-page' });
    expect(await t.query(api.recipes.get, { slug })).toBeNull();
    expect(await t.run((ctx) => ctx.db.query('recipes').collect())).toEqual([]);
    expect(await eve.query(api.favorites.mine, {})).toEqual([]);
    expect(await t.query(api.favorites.counts, { recipes: [slug] })).toEqual({});
    expect((await owner.query(api.admin.users)).find((u) => u.name === 'dana')).toMatchObject({ blocked: true, recipes: 0 });
    expect(await dana.query(api.users.me, {})).toBeNull(); // signed out
    await expect(owner.mutation(api.admin.deleteUserRecipes, { profileId: 'owner-page' })).rejects.toThrow('אי אפשר למחוק מנהל');
  });

  test("the owner can't be blocked", async () => {
    const t = setup();
    const owner = await signedIn(t, 'owner', true);
    await expect(owner.mutation(api.admin.block, { profileId: 'owner-page', blocked: true })).rejects.toThrow('אי אפשר לחסום מנהל');
  });
});

// Fill a user's space without going through the posting limits
async function addRecipes(t: T, profileId: string, n: number) {
  await t.run(async (ctx) => {
    const user = (await ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', profileId)).unique())!;
    for (let i = 0; i < n; i++)
      await ctx.db.insert('recipes', { authorId: user._id, slug: `${profileId}-${n}-${i}`, title: `מתכון ${i}`, tags: [], steps: [], status: 'link', updatedAt: Date.now() });
    await ctx.db.patch('users', user._id, { recipeCount: (user.recipeCount ?? 0) + n });
  });
}

describe('recipe space', () => {
  test('10 recipes to start; a request for more waits for the owner, and each approval adds 50', async () => {
    const t = setup();
    const owner = await signedIn(t, 'owner', true);
    const dana = await signedIn(t, 'dana');
    await expect(dana.mutation(api.users.requestSpace, {})).rejects.toThrow('עוד יש לך מקום');
    await addRecipes(t, 'dana-page', 10);
    expect(await dana.query(api.users.me, {})).toMatchObject({ recipeCount: 10, recipeQuota: 10, spaceRequested: false });
    await expect(dana.mutation(api.recipes.save, recipe())).rejects.toThrow('כל המקום שלך');

    await dana.mutation(api.users.requestSpace, {});
    expect((await dana.query(api.users.me, {}))?.spaceRequested).toBe(true);
    expect(await owner.query(api.admin.spaceRequests, {})).toMatchObject([{ profileId: 'dana-page', recipes: 10, recipeQuota: 10 }]);
    await expect(dana.query(api.admin.spaceRequests, {})).rejects.toThrow('רק למנהלי האתר');
    await expect(dana.mutation(api.admin.answerSpaceRequest, { profileId: 'dana-page', approve: true })).rejects.toThrow('רק למנהלי האתר');

    await owner.mutation(api.admin.answerSpaceRequest, { profileId: 'dana-page', approve: true });
    expect(await owner.query(api.admin.spaceRequests, {})).toEqual([]);
    expect(await dana.query(api.users.me, {})).toMatchObject({ recipeQuota: 60, spaceRequested: false });
    await dana.mutation(api.recipes.save, recipe());
    expect((await dana.query(api.users.me, {}))?.recipeCount).toBe(11);
    const last = (await dana.query(api.recipes.mine))[0].slug;
    await dana.mutation(api.recipes.remove, { slug: last }); // deleting makes room again
    expect((await dana.query(api.users.me, {}))?.recipeCount).toBe(10);
    await dana.mutation(api.recipes.save, recipe());

    // The next 50 need a new request
    await addRecipes(t, 'dana-page', 49);
    await expect(dana.mutation(api.recipes.save, recipe())).rejects.toThrow('כל המקום שלך');
    await dana.mutation(api.users.requestSpace, {});
    await owner.mutation(api.admin.answerSpaceRequest, { profileId: 'dana-page', approve: false });
    expect(await dana.query(api.users.me, {})).toMatchObject({ recipeQuota: 60, spaceRequested: false });
    await expect(owner.mutation(api.admin.answerSpaceRequest, { profileId: 'dana-page', approve: true })).rejects.toThrow('אין בקשה');
  });

  test('the owner sees how much the photos take', async () => {
    const t = setup();
    const owner = await signedIn(t, 'owner', true);
    await photo(t);
    await photo(t);
    expect(await owner.query(api.admin.storage, {})).toEqual({ files: 2, bytes: 8 });
  });
});

describe('cleanup', () => {
  afterEach(() => { vi.useRealTimers(); });

  test('photos no recipe uses are deleted after a day; used ones and new uploads stay', async () => {
    vi.useFakeTimers();
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const unused = await photo(t);
    const used = await photo(t);
    await dana.mutation(api.recipes.save, { ...recipe(), imageId: used });
    vi.advanceTimersByTime(25 * 60 * 60 * 1000);
    const fresh = await photo(t);
    await t.mutation(internal.cleanup.unusedUploads, {});
    expect(await photoExists(t, unused)).toBe(false);
    expect(await photoExists(t, used)).toBe(true);
    expect(await photoExists(t, fresh)).toBe(true);
  });
});

describe('favourites', () => {
  test("add and remove the owner's recipes and users' recipes; signed out there are none", async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    await expect(t.mutation(api.favorites.set, { recipe: 'ciabatta', on: true })).rejects.toThrow('צריך להתחבר');
    expect(await t.query(api.favorites.has, { recipe: 'ciabatta' })).toBe(false);

    const slug = await eve.mutation(api.recipes.save, recipe('של איב'));
    await dana.mutation(api.favorites.set, { recipe: 'ciabatta', on: true });
    await dana.mutation(api.favorites.set, { recipe: slug, on: true });
    await dana.mutation(api.favorites.set, { recipe: slug, on: true }); // twice is once
    expect(await dana.query(api.favorites.has, { recipe: slug })).toBe(true);
    expect(await eve.query(api.favorites.has, { recipe: slug })).toBe(false);
    const mine = await dana.query(api.favorites.mine, {});
    expect(mine.map((f) => f.recipe).sort()).toEqual(['ciabatta', slug].sort());
    expect(mine.find((f) => f.recipe === slug)?.card).toMatchObject({ title: 'של איב', author: 'eve', stepCount: 2 });
    expect(mine.find((f) => f.recipe === 'ciabatta')?.card).toBe(null);

    await dana.mutation(api.favorites.set, { recipe: 'ciabatta', on: false });
    expect((await dana.query(api.favorites.mine, {})).map((f) => f.recipe)).toEqual([slug]);
    await expect(dana.mutation(api.favorites.set, { recipe: '<script>', on: true })).rejects.toThrow('המתכון לא נמצא');
  });

  test('hidden or deleted recipes drop out of favourites', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    const owner = await signedIn(t, 'owner', true);
    const a = await eve.mutation(api.recipes.save, recipe('א'));
    const b = await eve.mutation(api.recipes.save, recipe('ב'));
    await dana.mutation(api.favorites.set, { recipe: a, on: true });
    await dana.mutation(api.favorites.set, { recipe: b, on: true });
    await owner.mutation(api.admin.hide, { slug: a, hidden: true });
    await eve.mutation(api.recipes.remove, { slug: b });
    expect(await dana.query(api.favorites.mine, {})).toEqual([]);
    const kim = await signedIn(t, 'kim');
    await expect(kim.mutation(api.favorites.set, { recipe: a, on: true })).rejects.toThrow('המתכון לא נמצא');
    // Deleting a recipe deletes its favourites
    expect(await t.run((ctx) => ctx.db.query('favorites').collect())).toHaveLength(1);
  });

  test("a user's page shows their favourites only if they chose so, and not hidden recipes or a blocked user's", async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    const owner = await signedIn(t, 'owner', true);
    const a = await eve.mutation(api.recipes.save, recipe('א'));
    const b = await eve.mutation(api.recipes.save, recipe('ב'));
    await dana.mutation(api.favorites.set, { recipe: 'ciabatta', on: true });
    await dana.mutation(api.favorites.set, { recipe: a, on: true });
    await dana.mutation(api.favorites.set, { recipe: b, on: true });
    expect(await t.query(api.favorites.of, { profileId: 'dana-page' })).toEqual([]); // private by default
    expect(await owner.query(api.favorites.of, { profileId: 'dana-page' })).toEqual([]);
    await dana.mutation(api.users.saveSettings, { name: '  דנה   כהן ', favoritesPublic: true });
    const me = await dana.query(api.users.me, {});
    expect([me?.name, me?.favoritesPublic]).toEqual(['דנה כהן', true]);
    await expect(dana.mutation(api.users.saveSettings, { name: '  ', favoritesPublic: true })).rejects.toThrow('השם ריק');
    await owner.mutation(api.admin.hide, { slug: b, hidden: true });
    const seen = (await t.query(api.favorites.of, { profileId: 'dana-page' })).map((f) => f.recipe);
    expect(seen.sort()).toEqual(['ciabatta', a].sort()); // signed out
    expect((await eve.query(api.favorites.of, { profileId: 'dana-page' })).map((f) => f.recipe)).toContain(b); // b's author sees it
    expect(await t.query(api.favorites.of, { profileId: 'nobody' })).toEqual([]);
    await dana.mutation(api.users.saveSettings, { name: 'דנה', favoritesPublic: false });
    expect(await t.query(api.favorites.of, { profileId: 'dana-page' })).toEqual([]);
    await dana.mutation(api.users.saveSettings, { name: 'דנה', favoritesPublic: true });
    await owner.mutation(api.admin.block, { profileId: 'dana-page', blocked: true });
    expect(await t.query(api.favorites.of, { profileId: 'dana-page' })).toEqual([]);
  });

  test('cards count everyone who favourites a recipe, private favourites too', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    const a = await eve.mutation(api.recipes.save, recipe('א'));
    await dana.mutation(api.favorites.set, { recipe: 'ciabatta', on: true });
    await dana.mutation(api.favorites.set, { recipe: 'ciabatta', on: true }); // twice counts once
    await eve.mutation(api.favorites.set, { recipe: 'ciabatta', on: true });
    await dana.mutation(api.favorites.set, { recipe: a, on: true });
    expect(await t.query(api.favorites.counts, { recipes: ['ciabatta', a, 'nothing'] })).toEqual({ ciabatta: 2, [a]: 1 });
    await eve.mutation(api.favorites.set, { recipe: 'ciabatta', on: false });
    await eve.mutation(api.favorites.set, { recipe: 'ciabatta', on: false });
    expect(await t.query(api.favorites.counts, { recipes: ['ciabatta'] })).toEqual({ ciabatta: 1 });
    await eve.mutation(api.recipes.remove, { slug: a });
    expect(await t.query(api.favorites.counts, { recipes: [a] })).toEqual({});
    await dana.mutation(api.users.deleteAccount, {});
    expect(await t.query(api.favorites.counts, { recipes: ['ciabatta'] })).toEqual({});
    await eve.mutation(api.favorites.set, { recipe: 'ciabatta', on: true });
    await t.run((ctx) => ctx.db.insert('favoriteCounts', { recipe: 'stale', count: 9 }));
    await t.mutation(internal.favorites.recount, {});
    expect(await t.query(api.favorites.counts, { recipes: ['ciabatta', 'stale'] })).toEqual({ ciabatta: 1 });
  });

  test('deleting an account deletes its favourites', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    await dana.mutation(api.favorites.set, { recipe: 'ciabatta', on: true });
    await dana.mutation(api.users.deleteAccount, {});
    expect(await t.run((ctx) => ctx.db.query('favorites').collect())).toEqual([]);
  });
});

describe('tags', () => {
  test('only tags from the list', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    await expect(dana.mutation(api.recipes.save, { ...recipe(), tags: ['מתוק', 'משהו גס'] })).rejects.toThrow('תגית לא מוכרת');
    const nine = ['מתוק', 'מלוח', 'עוגה', 'עוגיות', 'קינוח', 'גלידה', 'ממתק', 'חלבי', 'פרווה'];
    await expect(dana.mutation(api.recipes.save, { ...recipe(), tags: nine })).rejects.toThrow('אפשר עד 8 תגיות');
  });

  test("personal recipes: one's own and favourited ones, not other users'", async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const yossi = await signedIn(t, 'yossi');
    const admin = await signedIn(t, 'owner', true);
    const mine = await dana.mutation(api.recipes.save, { ...recipe('שלי'), tags: ['מתוק'] });
    const mineHidden = await dana.mutation(api.recipes.save, { ...recipe('שלי מוסתר'), tags: ['מתוק'] });
    await admin.mutation(api.admin.hide, { slug: mineHidden, hidden: true });
    await dana.mutation(api.recipes.save, { ...recipe('שלי מלוח'), tags: ['מלוח'] });
    const liked = await yossi.mutation(api.recipes.save, { ...recipe('אהוב'), tags: ['מתוק'] });
    await yossi.mutation(api.recipes.save, { ...recipe('זר'), tags: ['מתוק'] });
    await dana.mutation(api.favorites.set, { recipe: liked, on: true });
    await dana.mutation(api.favorites.set, { recipe: 'ciabatta', on: true }); // the owner's, not in the database

    const view = await dana.query(api.recipes.personal, {});
    expect(view.map((r) => r.title).sort()).toEqual(['אהוב', 'שלי', 'שלי מוסתר', 'שלי מלוח']);
    expect(view.find((r) => r.slug === mine)?.mine).toBe(true);
    expect(view.find((r) => r.slug === liked)).toMatchObject({ mine: false, author: 'yossi', tags: ['מתוק'] });

    // Not signed in: nothing
    expect(await t.query(api.recipes.personal, {})).toEqual([]);

    // A favourite that was hidden drops out; one's own hidden recipe stays (above)
    await admin.mutation(api.admin.hide, { slug: liked, hidden: true });
    expect((await dana.query(api.recipes.personal, {})).map((r) => r.title)).not.toContain('אהוב');
  });
});

describe('push notifications', () => {
  const device = (n: number) => ({ endpoint: `https://push.example/${n}`, p256dh: 'key', auth: 'secret' });
  // What was scheduled to be sent: [title, the user names it goes to]
  async function sent(t: T) {
    const jobs = await t.run((ctx) => ctx.db.system.query('_scheduled_functions').collect());
    const out: [string, string[]][] = [];
    for (const job of jobs.filter((j) => j.name.startsWith('pushSend'))) {
      const { title, userIds } = job.args[0] as { title: string; userIds: Id<'users'>[] };
      const names = await t.run(async (ctx) => Promise.all(userIds.map(async (id) => (await ctx.db.get('users', id))!.name)));
      out.push([title, names]);
    }
    return out;
  }

  test('a device subscribes for the signed-in user, and is dropped on unsubscribe', async () => {
    const t = setup();
    await expect(t.mutation(api.push.subscribe, device(1))).rejects.toThrow('צריך להתחבר');
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    await expect(dana.mutation(api.push.subscribe, { ...device(1), endpoint: 'http://not-https' })).rejects.toThrow();
    await dana.mutation(api.push.subscribe, device(1));
    expect(await dana.query(api.push.has, { endpoint: device(1).endpoint })).toBe(true);
    expect(await eve.query(api.push.has, { endpoint: device(1).endpoint })).toBe(false);
    // The same device signed in as someone else now gets their notifications
    await eve.mutation(api.push.subscribe, device(1));
    expect(await dana.query(api.push.has, { endpoint: device(1).endpoint })).toBe(false);
    expect(await t.run((ctx) => ctx.db.query('pushSubscriptions').collect())).toHaveLength(1);
    await t.mutation(api.push.unsubscribe, { endpoint: device(1).endpoint });
    expect(await eve.query(api.push.has, { endpoint: device(1).endpoint })).toBe(false);
  });

  test('at most 10 devices a user; deleting the account drops them', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    for (let n = 1; n <= 12; n++) await dana.mutation(api.push.subscribe, device(n));
    const left = await t.run((ctx) => ctx.db.query('pushSubscriptions').collect());
    expect(left.map((s) => s.endpoint)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => device(n).endpoint));
    await dana.mutation(api.users.deleteAccount, {});
    expect(await t.run((ctx) => ctx.db.query('pushSubscriptions').collect())).toHaveLength(0);
  });

  test('the owner hears of requests and reports; authors hear the answers; nobody of their own action', async () => {
    const t = setup();
    const owner = await signedIn(t, 'owner', true);
    const dana = await signedIn(t, 'dana');
    const slug = await dana.mutation(api.recipes.save, recipe());
    await dana.mutation(api.recipes.suggest, { slug, on: true });
    await approve(t, owner, slug);
    await dana.mutation(api.recipes.save, recipe('עוגה 2'));
    await dana.mutation(api.recipes.save, { ...recipe('עוגה 2'), slug }); // a change to approve: one message
    await dana.mutation(api.recipes.save, { ...recipe('עוגה 3'), slug }); // still the same change: no more
    await owner.mutation(api.admin.reject, { slug, note: 'חסרה תמונה' });
    await t.mutation(api.reports.report, { slug, reason: 'ספאם' });
    await owner.mutation(api.recipes.save, recipe('של המנהל')); // on the main page at once, nobody told
    expect(await sent(t)).toEqual([
      ['מתכון חדש מחכה לאישור', ['owner']],
      ['המתכון שלך אושר לעמוד הראשי', ['dana']],
      ['שינוי במתכון מחכה לאישור', ['owner']],
      ['השינויים במתכון שלך לא אושרו', ['dana']],
      ['דיווח על מתכון', ['owner']],
    ]);
  });

  test('space requests and their answers', async () => {
    const t = setup();
    const owner = await signedIn(t, 'owner', true);
    const dana = await signedIn(t, 'dana');
    await t.run(async (ctx) => {
      const u = await ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', 'dana-page')).unique();
      await ctx.db.patch('users', u!._id, { recipeQuota: 0 });
    });
    await dana.mutation(api.users.requestSpace, {});
    await owner.mutation(api.admin.answerSpaceRequest, { profileId: 'dana-page', approve: true });
    expect(await sent(t)).toEqual([
      ['בקשה למקום למתכונים נוספים', ['owner']],
      ['קיבלת מקום למתכונים נוספים', ['dana']],
    ]);
  });

  test('only devices of users who are still there and not blocked', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    await dana.mutation(api.push.subscribe, device(1));
    await eve.mutation(api.push.subscribe, device(2));
    const ids = await t.run(async (ctx) => (await ctx.db.query('users').collect()).map((u) => u._id));
    await t.run((ctx) => ctx.db.patch('users', ids[1], { blocked: true }));
    const devices = await t.query(internal.push.devices, { userIds: ids });
    expect(devices.map((d) => d.endpoint)).toEqual([device(1).endpoint]);
  });
});

describe('favourite users', () => {
  test('a heart on a user: counted, listed, and their recipes join the personal search', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    const cake = await eve.mutation(api.recipes.save, recipe('עוגה של איב'));
    const secret = await eve.mutation(api.recipes.save, recipe('סוד'));
    const owner = await signedIn(t, 'owner', true);
    await owner.mutation(api.admin.hide, { slug: secret, hidden: true });

    await expect(t.mutation(api.cooks.set, { profileId: 'eve-page', on: true })).rejects.toThrow('צריך להתחבר');
    await expect(dana.mutation(api.cooks.set, { profileId: 'dana-page', on: true })).rejects.toThrow('אי אפשר לסמן את עצמך');
    await dana.mutation(api.cooks.set, { profileId: 'eve-page', on: true });
    await dana.mutation(api.cooks.set, { profileId: 'eve-page', on: true }); // twice is once
    expect(await dana.query(api.cooks.has, { profileId: 'eve-page' })).toBe(true);
    expect((await t.query(api.recipes.profile, { profileId: 'eve-page' }))?.hearts).toBe(1);
    expect(await dana.query(api.cooks.mine, {})).toEqual([{ profileId: 'eve-page', name: 'eve', recipeCount: 2 }]);

    const personal = await dana.query(api.recipes.personal, {});
    expect(personal.map((r) => [r.slug, r.cook, r.mine])).toEqual([[cake, true, false]]); // not the hidden one
    expect(personal[0].ingredients).toHaveLength(2);

    // Others see the list only if dana shows her favourites
    expect(await t.query(api.cooks.of, { profileId: 'dana-page' })).toEqual([]);
    await dana.mutation(api.users.saveSettings, { name: 'dana', favoritesPublic: true });
    expect(await t.query(api.cooks.of, { profileId: 'dana-page' })).toHaveLength(1);

    await dana.mutation(api.cooks.set, { profileId: 'eve-page', on: false });
    expect((await t.query(api.recipes.profile, { profileId: 'eve-page' }))?.hearts).toBe(0);
    expect(await dana.query(api.recipes.personal, {})).toEqual([]);
  });

  test('deleting an account drops its hearts both ways; a blocked user drops out of lists', async () => {
    const t = setup();
    const dana = await signedIn(t, 'dana');
    const eve = await signedIn(t, 'eve');
    await signedIn(t, 'fay');
    await dana.mutation(api.cooks.set, { profileId: 'eve-page', on: true });
    await dana.mutation(api.cooks.set, { profileId: 'fay-page', on: true });
    await eve.mutation(api.cooks.set, { profileId: 'dana-page', on: true });
    await t.run(async (ctx) => {
      const fay = await ctx.db.query('users').withIndex('by_profileId', (q) => q.eq('profileId', 'fay-page')).unique();
      await ctx.db.patch('users', fay!._id, { blocked: true });
    });
    expect((await dana.query(api.cooks.mine, {})).map((c) => c.name)).toEqual(['eve']);
    await dana.mutation(api.users.deleteAccount, {});
    expect((await t.query(api.recipes.profile, { profileId: 'eve-page' }))?.hearts).toBe(0);
    expect(await t.run((ctx) => ctx.db.query('favoriteUsers').collect())).toEqual([]);
  });
});
