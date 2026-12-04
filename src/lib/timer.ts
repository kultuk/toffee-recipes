// Step timers for cooking mode. A step gets a timer when its text names a time:
// "15 דקות", "דקה", "חצי שעה", "רבע שעה", "שעה", "שעתיים", "2 שעות".
// Each step has one timer, shown in every element made by timerElement() for it.

export function stepSeconds(text: string): number {
  const t = text.replace(/[⁦-⁩]/g, '');
  let m;
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*דקות/))) return Math.round(Number(m[1]) * 60);
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*שעות/))) return Math.round(Number(m[1]) * 3600);
  if (/חצי שעה/.test(t)) return 1800;
  if (/רבע שעה/.test(t)) return 900;
  if (/שעתיים/.test(t)) return 7200;
  if (/(^|[\s-])(ל|ב)?שעה/.test(t)) return 3600;
  if (/(^|[\s-])(ל|ב)?דקה/.test(t)) return 60;
  return 0;
}

interface Timer { total: number; left: number; endAt: number; done: boolean }
const timers = new Map<number, Timer>();
let tick: number | undefined;
let audio: AudioContext | undefined;

const running = (t: Timer) => t.endAt > 0;
const remaining = (t: Timer) => (running(t) ? Math.max(0, (t.endAt - Date.now()) / 1000) : t.left);
const clock = (s: number) => {
  s = Math.ceil(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

function beep() {
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  if (!audio) return;
  [0, 0.45, 0.9].forEach((at) => {
    const o = audio!.createOscillator(), g = audio!.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.3, audio!.currentTime + at);
    g.gain.exponentialRampToValueAtTime(0.001, audio!.currentTime + at + 0.35);
    o.connect(g).connect(audio!.destination);
    o.start(audio!.currentTime + at);
    o.stop(audio!.currentTime + at + 0.4);
  });
}

function render() {
  document.querySelectorAll<HTMLElement>('.timer[data-timer]').forEach((el) => {
    const t = timers.get(Number(el.dataset.timer))!;
    const time = el.querySelector<HTMLElement>('.time')!;
    time.textContent = t.done ? 'הזמן נגמר!' : clock(remaining(t));
    time.dir = t.done ? 'rtl' : 'ltr'; // digits left to right, the message right to left
    el.classList.toggle('running', running(t));
    el.classList.toggle('done', t.done);
    el.querySelector('.go')!.textContent = running(t) ? 'עצירה' : t.left < t.total && !t.done ? 'המשך' : 'הפעלת טיימר';
  });
}

function update() {
  for (const t of timers.values()) {
    if (running(t) && remaining(t) <= 0) { t.endAt = 0; t.left = 0; t.done = true; beep(); }
  }
  render();
  if (![...timers.values()].some(running)) { clearInterval(tick); tick = undefined; }
}

function toggle(step: number) {
  const t = timers.get(step)!;
  audio ??= new AudioContext(); // made on a tap, so phones let it play
  if (running(t)) { t.left = remaining(t); t.endAt = 0; }
  else {
    if (t.done || t.left <= 0) { t.left = t.total; t.done = false; }
    t.endAt = Date.now() + t.left * 1000;
    tick ??= window.setInterval(update, 250);
  }
  render();
}

function reset(step: number) {
  const t = timers.get(step)!;
  Object.assign(t, { left: t.total, endAt: 0, done: false });
  update();
}

// A timer for the step, or null when the step names no time
export function timerElement(step: number, text: string): HTMLElement | null {
  const total = stepSeconds(text);
  if (!total) return null;
  if (!timers.has(step)) timers.set(step, { total, left: total, endAt: 0, done: false });
  const el = document.createElement('div');
  el.className = 'timer';
  el.dataset.timer = String(step);
  el.innerHTML = '<span class="time" role="timer" aria-live="off"></span><button type="button" class="go ink"></button><button type="button" class="reset ink" aria-label="איפוס" title="איפוס">↺</button>';
  el.querySelector('.go')!.addEventListener('click', () => toggle(step));
  el.querySelector('.reset')!.addEventListener('click', () => reset(step));
  queueMicrotask(render);
  return el;
}
