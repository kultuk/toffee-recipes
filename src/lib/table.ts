// The recipe table as HTML, shared by the built pages (RecipeTable.astro) and the pages
// drawn in the browser from Convex. One instruction per column; each step cell spans every
// ingredient added so far, with one empty cell per remaining row below.
import { scale, type Amount } from './scale';

export interface Step { do: Amount; add: Amount[] }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const data = (a: Amount) => (typeof a === 'string' ? '' : ` data-amount="${esc(JSON.stringify(a))}"`);

export const tableHtml = (steps: Step[]) => `<div class="frame ink"><div class="scroll">${tableInner(steps)}</div></div>`;

// The table alone, to draw again inside the frame (another variant of the recipe)
export function tableInner(steps: Step[]): string {
  const ingredients = steps.flatMap((s) => s.add);
  const total = ingredients.length;
  let count = 0;
  // A step before any ingredient ("לחמם תנור") still gets the first row, or it would not show
  const added = steps.map((s) => (count += s.add.length));
  const spans = added.map((n) => Math.max(1, n));
  const head = `<tr><th class="ing">מצרכים</th>${steps.map((_, i) => `<th data-head="${i}">שלב ${i + 1}</th>`).join('')}</tr>`;
  const rows = ingredients.map((name, row) => {
    const cells = steps.map((s, i) => {
      let html = '';
      if (row === 0) html += `<td class="step" rowspan="${spans[i]}" data-step="${i}"${data(s.do)}>${esc(scale(s.do, 1))}</td>`;
      if (row >= spans[i]) html += `<td class="empty${row >= (spans[i + 1] ?? total) ? ' open' : ''}"></td>`;
      return html;
    });
    const from = added.findIndex((n) => row < n);
    return `<tr><th class="ing" scope="row"${data(name)} data-from="${from}">${esc(scale(name, 1))}</th>${cells.join('')}</tr>`;
  });
  return `<table class="recipe-table"><thead>${head}</thead><tbody>${rows.join('')}</tbody></table>`;
}

// With a mouse, drag the table sideways (touchpads and phones already scroll it)
export function enableDrag(el: HTMLElement) {
  let startX = 0, startScroll = 0, dragging = false, moved = false;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || el.scrollWidth <= el.clientWidth) return;
    e.preventDefault(); // stop text selection, which keeps Firefox from dragging
    dragging = true; moved = false; startX = e.clientX; startScroll = el.scrollLeft;
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) < 5) return;
    if (!moved) { moved = true; el.setPointerCapture(e.pointerId); el.classList.add('dragging'); }
    el.scrollLeft = startScroll - dx;
  });
  const end = () => { dragging = false; el.classList.remove('dragging'); };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  // A drag is not a click on a step
  el.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
}
