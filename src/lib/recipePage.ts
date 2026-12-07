// The recipe page's behaviour: amounts (doubling, vegan), cooking mode, full-screen cards,
// table scroll buttons and share. Used by the built recipe pages and by user recipes,
// which call it after drawing the table.
import { scale } from './scale';
import { shareRecipe } from './share';
import { timerElement } from './timer';
import { enableDrag } from './table';

export function initRecipePage() {
  document.querySelector('#share')!.addEventListener('click', shareRecipe);
  const select = document.querySelector<HTMLSelectElement>('#factor')!;
  const veganButton = document.querySelector<HTMLButtonElement>('#vegan');
  function update() {
    const factor = Number(select.value);
    const vegan = veganButton?.getAttribute('aria-pressed') === 'true';
    document.querySelectorAll<HTMLElement>('[data-amount]').forEach((el) => {
      const amount = JSON.parse(el.dataset.amount!);
      el.textContent = scale((vegan && amount.vegan) || amount, factor);
    });
    if (current >= 0) show(current);
  }
  select.addEventListener('change', update);
  veganButton?.addEventListener('click', () => {
    veganButton.setAttribute('aria-pressed', String(veganButton.getAttribute('aria-pressed') !== 'true'));
    update();
  });

  // Cooking mode: highlight one step and its ingredients, keep the screen on
  const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
  const all = (s: string) => document.querySelectorAll<HTMLElement>(s);
  const cook = $<HTMLButtonElement>('#cook');
  const bar = $('#bar');
  const steps = all('[data-step]');
  let current = -1;
  let lock: WakeLockSentinel | undefined;

  function show(i: number) {
    current = i;
    steps.forEach((el) => el.classList.toggle('active', Number(el.dataset.step) === i));
    all('[data-head]').forEach((el) => el.classList.toggle('active', Number(el.dataset.head) === i));
    all('[data-from]').forEach((el) => {
      const from = Number(el.dataset.from);
      el.classList.toggle('added', from === i);
      el.classList.toggle('earlier', i >= 0 && from < i);
    });
    if (i < 0) return;
    const added = [...all(`[data-from="${i}"]`)].map((el) => el.textContent);
    $('#bar-title').textContent = `שלב ${i + 1} מתוך ${steps.length}:`;
    $('#bar-text').textContent = steps[i].textContent;
    $('#bar-list').replaceChildren(...added.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
    $<HTMLButtonElement>('#prev').disabled = i === 0;
    $<HTMLButtonElement>('#next').disabled = i === steps.length - 1;
    steps[i].scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  async function keepAwake() {
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed or unsupported */ }
    if (current < 0) lock?.release();
  }

  cook.addEventListener('click', () => {
    const on = current < 0;
    if (!on) closeCards();
    cook.setAttribute('aria-pressed', String(on));
    cook.textContent = on ? 'סיום בישול' : 'מצב בישול';
    document.body.classList.toggle('cooking', on);
    bar.hidden = !on;
    show(on ? 0 : -1);
    if (on) $('.frame').scrollIntoView({ block: 'start' });
    if (on) { keepAwake(); openCards(); } else lock?.release(); // starts on the full-screen cards
  });
  $('#prev').addEventListener('click', () => show(current - 1));
  $('#next').addEventListener('click', () => show(current + 1));
  steps.forEach((el) => el.addEventListener('click', () => { if (current >= 0) show(Number(el.dataset.step)); }));

  // Full screen: one card per step (new ingredients, the instruction, "step x of n").
  // Swipe, tap the card's sides or use the arrow keys; the next step is on the left.
  const cards = $('#cards');
  const track = cards.querySelector<HTMLElement>('.track')!;
  let opening = false;
  const ticked = new Set<string>(); // checked ingredients, kept while the page is open
  const cardAt = () => Math.round(Math.abs(track.scrollLeft) / track.clientWidth);
  const goTo = (i: number, smooth = true) => {
    i = Math.max(0, Math.min(steps.length - 1, i));
    track.scrollTo({ left: -i * track.clientWidth, behavior: smooth ? 'smooth' : 'instant' });
  };
  function openCards() {
    track.replaceChildren(...[...steps].map((step, i) => {
      const card = document.createElement('section');
      card.className = 'card';
      card.innerHTML = '<div class="panel ink"><button type="button" class="close ink" aria-label="סגירה" title="סגירה">✕</button><ul class="new"></ul><p class="do"></p><p class="count"></p></div>';
      const list = card.querySelector('ul')!;
      all(`[data-from="${i}"]`).forEach((el, j) => {
        const li = document.createElement('li');
        li.innerHTML = '<label><input type="checkbox"> <span></span></label>';
        const box = li.querySelector('input')!, key = `${i}-${j}`;
        li.querySelector('span')!.textContent = el.textContent;
        box.checked = ticked.has(key);
        box.addEventListener('change', () => { if (box.checked) ticked.add(key); else ticked.delete(key); });
        list.append(li);
      });
      card.querySelector('.do')!.textContent = step.textContent;
      const timer = timerElement(i, step.textContent!);
      if (timer) card.querySelector('.do')!.after(timer);
      card.querySelector('.count')!.textContent = `שלב ${i + 1} מתוך ${steps.length}`;
      return card;
    }));
    cards.hidden = false;
    document.documentElement.classList.add('cards-open');
    opening = true;
    goTo(current, false);
    requestAnimationFrame(() => { goTo(current, false); opening = false; });
    // Phones and small screens only: on a computer the card sits over the faded page
    if (!matchMedia('(min-width: 48rem)').matches) cards.requestFullscreen?.().catch(() => {});
    cards.focus();
  }
  function closeCards() {
    if (cards.hidden) return;
    cards.hidden = true;
    document.documentElement.classList.remove('cards-open');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    show(current);
  }
  $('#full').addEventListener('click', openCards);
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) closeCards(); });
  track.addEventListener('scroll', () => { if (!opening && !cards.hidden) current = cardAt(); }, { passive: true });
  track.addEventListener('click', (e) => {
    if ((e.target as Element).closest('.close')) return closeCards();
    if ((e.target as Element).closest('.new, .timer')) return; // ticking an ingredient or using the timer
    const x = e.clientX / track.clientWidth;
    if (x < 0.3) goTo(cardAt() + 1);
    else if (x > 0.7) goTo(cardAt() - 1);
  });
  cards.tabIndex = -1;
  cards.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') goTo(cardAt() + 1);
    else if (e.key === 'ArrowRight') goTo(cardAt() - 1);
    else if (e.key === 'Escape') closeCards();
    else return;
    e.preventDefault();
  });
  addEventListener('resize', () => { if (!cards.hidden) goTo(current, false); });

  document.addEventListener('visibilitychange', () => {
    if (current >= 0 && document.visibilityState === 'visible') keepAwake();
  });

  const scroller = $('.scroll');
  const hint = $('.hint');
  // Buttons that scroll the table, for mice and browsers that hide the scrollbar.
  // The table is right to left: later steps are at negative scrollLeft.
  const back = $<HTMLButtonElement>('#back'), fwd = $<HTMLButtonElement>('#fwd');
  const checkWidth = () => {
    const max = scroller.scrollWidth - scroller.clientWidth;
    hint.hidden = max <= 0;
    back.disabled = Math.abs(scroller.scrollLeft) < 2;
    fwd.disabled = Math.abs(scroller.scrollLeft) > max - 2;
  };
  const page = (dir: number) => scroller.scrollBy({ left: dir * scroller.clientWidth * 0.7, behavior: 'smooth' });
  back.addEventListener('click', () => page(1));
  fwd.addEventListener('click', () => page(-1));
  scroller.addEventListener('scroll', checkWidth, { passive: true });
  addEventListener('resize', checkWidth);
  checkWidth();
  enableDrag(scroller);
}
