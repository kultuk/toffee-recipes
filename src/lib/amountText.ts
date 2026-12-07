// How the editor reads an ingredient line: a number or a unit word ("כף", "חצי כוס") makes an amount
// that doubles with the page; anything else stays text
import type { Amount } from './scale';

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75 };
// Units that mean one of them without a number ("כף שמן"), and their plural for other amounts.
// Not "קורט": a pinch stays a pinch.
const UNITS: Record<string, string> = {
  כף: 'כפות', כפית: 'כפיות', כוס: 'כוסות', פרוסה: 'פרוסות', פרוסת: 'פרוסות', חבילה: 'חבילות', חבילת: 'חבילות',
  קופסה: 'קופסאות', קופסת: 'קופסאות', שקית: 'שקיות', ביצה: 'ביצים', שן: 'שיני', גביע: 'גביעים', צרור: 'צרורות',
  חופן: 'חופנים', מקל: 'מקלות', קילו: 'קילו', ליטר: 'ליטר',
};

// A plural unit's singular, plain and before a noun ("2 פרוסות לחם" at ×½ is "פרוסת לחם")
const SINGULAR: Record<string, [string, string]> = {
  כפות: ['כף', 'כף'], כפיות: ['כפית', 'כפית'], כוסות: ['כוס', 'כוס'], פרוסות: ['פרוסה', 'פרוסת'], חבילות: ['חבילה', 'חבילת'],
  קופסאות: ['קופסה', 'קופסת'], שקיות: ['שקית', 'שקית'], ביצים: ['ביצה', 'ביצה'], שיני: ['שן', 'שן'], גביעים: ['גביע', 'גביע'],
  צרורות: ['צרור', 'צרור'], חופנים: ['חופן', 'חופן'], מקלות: ['מקל', 'מקל'],
};

// "כף שמן", "חצי כוס סוכר", "1 כף מלח": one unit (or half), with forms for 1, ½ and ¼
function unitAmount(qty: number, unit: string, rest: string): Amount {
  const one = `${unit} ${rest}`.trim();
  return { qty, many: `{n} ${UNITS[unit]} ${rest}`.trim(), one, half: `חצי ${one}`, quarter: `רבע ${one}` };
}

// "2 כוסות קמח" and "כף שמן" double; "קורט מלח" stays as it is
export function parseAmount(t: string): Amount {
  const [first, ...words] = t.split(' ');
  if (UNITS[first]) return unitAmount(1, first, words.join(' '));
  if ((first === 'חצי' || first === 'רבע') && UNITS[words[0]]) return unitAmount(first === 'חצי' ? 0.5 : 0.25, words[0], words.slice(1).join(' '));
  const m = t.match(/^(\d+(?:[.,]\d+)?|\d*[½¼¾])(?:\s*-\s*(\d+(?:[.,]\d+)?))?\s+(.+)$/);
  if (!m) return t;
  const [unit, ...rest] = m[3].split(' ');
  const num = (s: string) => {
    const f = s.match(/^(\d*)([½¼¾])$/);
    return f ? Number(f[1] || 0) + FRACTIONS[f[2]] : Number(s.replace(',', '.'));
  };
  const qty = m[2] ? [num(m[1]), num(m[2])] : num(m[1]);
  // "0 גרם" or an amount past what the backend takes stays text, not an amount
  if ([qty].flat().some((n) => !(n > 0 && n <= 100000))) return t;
  // "1 כף מלח", "2 כף מלח": a unit written in the singular gets its plural for other amounts
  if (UNITS[unit] && typeof qty === 'number') return unitAmount(qty, unit, rest.join(' '));
  if (SINGULAR[unit] && typeof qty === 'number') return unitAmount(qty, SINGULAR[unit][rest.length ? 1 : 0], rest.join(' '));
  return { qty, many: `{n} ${m[3]}` };
}

