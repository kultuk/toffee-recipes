export type Amount =
  | string // never changes
  | {
      qty: number | number[]; // two numbers mean a range
      many: string; // "{n}" is replaced by the scaled amount
      one?: string; // used when the result is exactly 1
      half?: string; // used when the result is exactly 0.5
      quarter?: string; // used when the result is exactly 0.25
      at?: Record<string, string>; // fixed text for a page factor, e.g. {0.5: '6 כפות חלב'}
      vegan?: Amount; // replaces this one in the vegan version
    };

const fractions: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };

function num(v: number): string {
  const whole = Math.floor(v);
  const f = fractions[String(v - whole)];
  return f ? `${whole || ''}${f}` : String(v);
}

export function scale(a: Amount, factor: number): string {
  if (typeof a === 'string') return a;
  const fixed = a.at?.[String(factor)];
  if (fixed) return fixed;
  const values = [a.qty].flat().map((q) => q * factor);
  if (values.length === 1) {
    const special = values[0] === 1 ? a.one : values[0] === 0.5 ? a.half : values[0] === 0.25 ? a.quarter : undefined;
    if (special) return special;
  }
  // Isolate as left-to-right, otherwise 1½ shows as ½1 inside Hebrew text
  return a.many.replace('{n}', `\u2066${values.map(num).join('-')}\u2069`);
}
