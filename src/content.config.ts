import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const fields = {
  qty: z.union([z.number(), z.array(z.number())]),
  many: z.string(),
  one: z.string().optional(),
  half: z.string().optional(),
  quarter: z.string().optional(),
  at: z.record(z.string(), z.string()).optional(),
};
const amount = z.union([z.string(), z.object(fields)]);

export const collections = {
  recipes: defineCollection({
    loader: glob({ pattern: '*.yaml', base: './src/data/recipes' }),
    schema: ({ image }) => z.object({
      image: image().optional(),
      title: z.string(),
      tags: z.array(z.string()).default([]),
      order: z.number().default(100),
      added: z.coerce.date(),
      steps: z.array(z.object({ do: amount, add: z.array(amount).default([]) })),
      base: z.string().optional(), // the base recipe's name in the variant picker
      variants: z.array(z.unknown()).optional(), // read with readVariants (src/lib/variants.ts)
    }),
  }),
};
