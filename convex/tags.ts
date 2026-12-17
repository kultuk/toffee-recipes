// The tags a user recipe may have: users pick from this list and can't make up their own, so nobody
// sees a tag the site's managers didn't choose. Used by the editor and checked by recipes.save.
// Gathered from the categories of big Israeli recipe sites; add or remove tags here.
export const TAG_GROUPS: { name: string; tags: string[] }[] = [
  { name: 'סוג מנה', tags: ['מנה עיקרית', 'תוספת', 'סלט', 'מרק', 'תבשיל', 'מאפה', 'לחם', 'פשטידה', 'פיצה', 'פסטה', 'אורז', 'ממרח', 'רוטב', 'כריך'] },
  { name: 'מתוקים', tags: ['עוגה', 'עוגיות', 'קינוח', 'גלידה', 'ממתק'] },
  { name: 'מרכיב עיקרי', tags: ['עוף', 'בשר', 'דגים', 'ביצים', 'ירקות', 'קטניות', 'שוקולד', 'גבינה'] },
  { name: 'כשרות ותזונה', tags: ['חלבי', 'בשרי', 'פרווה', 'טבעוני', 'צמחוני', 'ללא גלוטן', 'ללא סוכר', 'בריא'] },
  { name: 'טעם', tags: ['מתוק', 'מלוח'] },
  { name: 'מתי ולמי', tags: ['ארוחת בוקר', 'ארוחת ערב', 'שבת', 'אירוח', 'ילדים'] },
  { name: 'זמן ועבודה', tags: ['מהיר', 'סיר אחד', 'ללא אפייה'] },
  { name: 'חגים', tags: ['ראש השנה', 'סוכות', 'חנוכה', 'ט"ו בשבט', 'פורים', 'פסח', 'שבועות'] },
];

export const TAGS: string[] = TAG_GROUPS.flatMap((g) => g.tags);
export const isTag = (t: string) => TAGS.includes(t);
