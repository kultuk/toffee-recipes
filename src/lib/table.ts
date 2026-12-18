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
  let count = 0;
  const added = steps.map((s) => (count += s.add.length));
  // Steps before any ingredient ("לחמם תנור") get a row of their own, "לפני שמתחילים", above the
  // first ingredient; the other steps start at the first ingredient, with a blank cell above them
  const lead = added[0] === 0 ? 1 : 0;
  const total = lead + ingredients.length;
  const early = added.map((n) => lead === 1 && n === 0);
  const start = early.map((e) => (e ? 0 : lead));
  const end = added.map((n, i) => (early[i] ? 1 : lead + n)); // the row below the step's cell
  const head = `<tr><th class="ing">מצרכים</th>${steps.map((_, i) => `<th data-head="${i}">שלב ${i + 1}</th>`).join('')}</tr>`;
  const rows = Array.from({ length: total }, (_, row) => {
    const cells = steps.map((s, i) => {
      if (row < start[i]) return '<td class="before"></td>';
      if (row === start[i]) return `<td class="step" rowspan="${end[i] - start[i]}" data-step="${i}"${data(s.do)}>${esc(scale(s.do, 1))}</td>`;
      if (row >= end[i]) return `<td class="empty${row >= (end[i + 1] ?? total) ? ' open' : ''}"></td>`;
      return '';
    });
    if (row < lead) return `<tr><th class="ing before-start" scope="row">לפני שמתחילים</th>${cells.join('')}</tr>`;
    const k = row - lead;
    const name = ingredients[k];
    const from = added.findIndex((n) => k < n);
    return `<tr><th class="ing" scope="row"${data(name)} data-from="${from}">${esc(scale(name, 1))}</th>${cells.join('')}</tr>`;
  });
  return `<table class="recipe-table"><thead>${head}</thead><tbody>${rows.join('')}</tbody></table>`;
}

// The steps' heading row stays in view, under the small header bar, while the page scrolls past a long
// table. Not CSS sticky: the table's sideways scroller would hold it. Returns a call for after a redraw.
export function stickyHead(scroller: HTMLElement) {
  let queued = false;
  const update = () => {
    queued = false;
    const table = scroller.querySelector<HTMLElement>('.recipe-table');
    const cells = table ? [...table.querySelectorAll<HTMLElement>('thead th')] : [];
    if (!table || !cells.length) return;
    const bar = document.querySelector<HTMLElement>('.mini.docked');
    const line = bar ? bar.getBoundingClientRect().bottom : 0;
    const box = table.getBoundingClientRect(), head = cells[0].offsetHeight;
    // Stops a row short of the table's end, so it never covers the last ingredient alone
    const y = Math.max(0, Math.min(line - box.top, box.height - head * 2));
    for (const c of cells) c.style.transform = y > 0 ? `translateY(${y}px)` : '';
    table.classList.toggle('head-stuck', y > 0);
  };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener('resize', update);
  update();
  return update;
}

// A second scrollbar above the table, moving with the one below it, so a long table can be scrolled
// sideways without first scrolling down to its end. Shown only while the table is wider than its frame.
// Returns a call for after a redraw (the width changes).
export function topScrollbar(scroller: HTMLElement) {
  const bar = document.createElement('div');
  bar.className = 'scroll-top no-print';
  bar.setAttribute('aria-hidden', 'true');
  const inner = document.createElement('div');
  bar.append(inner);
  scroller.before(bar);
  let from: HTMLElement | null = null; // which one is being scrolled, so they don't echo each other
  const follow = (a: HTMLElement, b: HTMLElement) => a.addEventListener('scroll', () => {
    if (from && from !== a) return;
    from = a;
    b.scrollLeft = a.scrollLeft;
    requestAnimationFrame(() => { from = null; });
  }, { passive: true });
  follow(scroller, bar);
  follow(bar, scroller);
  const size = () => {
    inner.style.width = `${scroller.scrollWidth}px`;
    bar.hidden = scroller.scrollWidth <= scroller.clientWidth + 1;
    bar.scrollLeft = scroller.scrollLeft;
  };
  addEventListener('resize', size);
  size();
  return size;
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
