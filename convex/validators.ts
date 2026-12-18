import { v, type Infer } from 'convex/values';

// A recipe's name: at most two lines in the small header bar on a phone (also a variant's own name)
export const MAX_TITLE = 45;

// The same shape as an amount in the recipe YAML files (see src/lib/scale.ts)
const scalable = {
  qty: v.union(v.number(), v.array(v.number())),
  many: v.string(),
  one: v.optional(v.string()),
  half: v.optional(v.string()),
  quarter: v.optional(v.string()),
  at: v.optional(v.record(v.string(), v.string())),
};
export const amount = v.union(v.string(), v.object({ ...scalable, vegan: v.optional(v.object(scalable)) }));
export const step = v.object({ do: amount, add: v.array(amount) });
// A variant of the recipe (src/lib/variants.ts): one entry per step, with only what changes there
export const variantStep = v.object({
  do: v.optional(amount),
  swap: v.optional(v.array(v.object({ i: v.number(), to: v.union(amount, v.null()) }))),
  extra: v.optional(v.array(amount)),
});
export const variant = v.object({ name: v.string(), title: v.optional(v.string()), steps: v.array(variantStep) });
export const status = v.union(v.literal('link'), v.literal('waiting'), v.literal('public'), v.literal('hidden'));

export type Amount = Infer<typeof amount>;
export type Step = Infer<typeof step>;
export type Variant = Infer<typeof variant>;
